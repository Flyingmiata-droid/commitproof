import * as vscode from "vscode";
import {
  MAX_ATTEMPTS,
  draftEnforced,
  hasCommitlint,
  getStagedDiff,
  getBranch,
  getStagedFiles,
  ticketFromBranch,
  scopeFromFiles,
} from "./core";

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand("commitproof.generate", generateCommitMessage)
  );
}

export function deactivate() {}

async function generateCommitMessage() {
  const cfg = vscode.workspace.getConfiguration("commitproof");
  const apiKey = await ensureApiKey(cfg);
  if (!apiKey) {
    return; // no key, and the user dismissed the setup prompt
  }

  const repo = getActiveRepo();
  if (!repo) {
    vscode.window.showErrorMessage("Commitproof: no git repository found.");
    return;
  }

  const cwd = repo.rootUri.fsPath;
  const diff = await getStagedDiff(cwd);
  if (!diff.trim()) {
    vscode.window.showWarningMessage("Commitproof: no staged changes to describe. Stage files first.");
    return;
  }

  let instructions = cfg.get<string>("instructions") ?? "";
  const model = cfg.get<string>("model") || "claude-sonnet-4-6";
  const enforce = cfg.get<boolean>("enforce") !== false && hasCommitlint(cwd);

  // Branch/scope injection: ticket from branch (hint), scope from changed paths (deterministic).
  const ticket = ticketFromBranch(await getBranch(cwd));
  const scope = scopeFromFiles(await getStagedFiles(cwd));
  if (ticket) {
    instructions += `\n\nReference ticket ${ticket} in the message, placed per the convention above.`;
  }

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.SourceControl, title: "Commitproof: drafting commit..." },
    async () => {
      try {
        const { message, passed, errors } = await draftEnforced({
          apiKey,
          model,
          instructions,
          diff,
          cwd,
          enforce,
          scope,
          ticket,
        });
        repo.inputBox.value = message;
        if (enforce && !passed) {
          vscode.window.showWarningMessage(
            `Commitproof: couldn't satisfy commitlint after ${MAX_ATTEMPTS} tries - review before committing.\n${errors}`
          );
        }
      } catch (err) {
        vscode.window.showErrorMessage(`Commitproof: ${(err as Error).message}`);
      }
    }
  );
}

const KEYS_URL = "https://console.anthropic.com/settings/keys";

/** Return a usable API key, guiding the user through first-time setup if none is set. */
async function ensureApiKey(cfg: vscode.WorkspaceConfiguration): Promise<string | undefined> {
  const existing = cfg.get<string>("apiKey") || process.env.ANTHROPIC_API_KEY || "";
  if (existing) {
    return existing;
  }
  const choice = await vscode.window.showInformationMessage(
    "Commitproof needs an Anthropic API key to draft commit messages - it costs a fraction of a cent per commit.",
    "Paste API key",
    "Get a key"
  );
  if (!choice) {
    return undefined;
  }
  if (choice === "Get a key") {
    await vscode.env.openExternal(vscode.Uri.parse(KEYS_URL));
  }
  return promptForApiKey(cfg);
}

/** Ask for the key, validate it, and persist it to the user's global settings. */
async function promptForApiKey(cfg: vscode.WorkspaceConfiguration): Promise<string | undefined> {
  const key = await vscode.window.showInputBox({
    title: "Paste your Anthropic API key",
    placeHolder: "sk-ant-...",
    prompt: "Stored in your VS Code settings. Get one at " + KEYS_URL,
    password: true,
    ignoreFocusOut: true,
    validateInput: (v) => {
      const t = v.trim();
      if (!t) {
        return null;
      }
      if (!t.startsWith("sk-ant-")) {
        return "Anthropic keys start with sk-ant-";
      }
      if (t.length < 40) {
        return "That looks too short - paste the full key.";
      }
      return null;
    },
  });
  const trimmed = key?.trim();
  if (!trimmed) {
    return undefined;
  }
  await cfg.update("apiKey", trimmed, vscode.ConfigurationTarget.Global);
  return trimmed;
}

/** Active repo from the built-in git extension. */
function getActiveRepo(): any | undefined {
  const git = vscode.extensions.getExtension("vscode.git")?.exports;
  const api = git?.getAPI(1);
  return api?.repositories?.[0];
}
