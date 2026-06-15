import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import * as fs from "node:fs";
import * as path from "node:path";

const execFileAsync = promisify(execFile);
export const MAX_ATTEMPTS = 3;

export interface DraftOpts {
  apiKey: string;
  model: string;
  instructions: string;
  diff: string;
  cwd: string;
  enforce: boolean;
  /** Conventional-commit scope to inject deterministically (from changed paths). */
  scope?: string;
  /** Ticket ID (from branch name) to guarantee in the message. */
  ticket?: string;
}

export type DraftFn = (apiKey: string, model: string, instructions: string, diff: string) => Promise<string>;
export type LintFn = (cwd: string, message: string) => Promise<{ ok: boolean; output: string }>;

/**
 * Draft, then (if enforcing) regenerate until the message passes commitlint.
 * draftFn/lintFn are injectable so the loop is testable without an API key.
 */
export async function draftEnforced(
  o: DraftOpts,
  draftFn: DraftFn = draft,
  lintFn: LintFn = lint
): Promise<{ message: string; passed: boolean; errors: string; attempts: number }> {
  let message = "";
  let errors = "";

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const feedback =
      attempt === 0
        ? ""
        : `\n\nYour previous attempt FAILED commitlint. Fix every error.\n` +
          `Previous message:\n${message}\n\ncommitlint output:\n${errors}`;

    message = await draftFn(o.apiKey, o.model, o.instructions + feedback, o.diff);
    message = applyScope(message, o.scope);
    message = applyTicket(message, o.ticket);

    if (!o.enforce) {
      return { message, passed: true, errors: "", attempts: attempt + 1 };
    }

    const result = await lintFn(o.cwd, message);
    if (result.ok) {
      return { message, passed: true, errors: "", attempts: attempt + 1 };
    }
    errors = result.output;
  }

  return { message, passed: false, errors, attempts: MAX_ATTEMPTS };
}

/** Ticket ID from a branch name, e.g. feature/JIRA-123-foo -> JIRA-123. */
export function ticketFromBranch(branch: string): string | undefined {
  const m = branch.match(/([A-Z][A-Z0-9]+-\d+)/);
  return m ? m[1] : undefined;
}

/** Scope from changed paths in a monorepo: packages/<x>/.. or apps/<x>/.. -> <x>, only if unanimous. */
export function scopeFromFiles(files: string[]): string | undefined {
  if (files.length === 0) {
    return undefined;
  }
  const scopes = new Set<string>();
  for (const f of files) {
    const m = f.replace(/\\/g, "/").match(/^(?:packages|apps)\/([^/]+)\//);
    if (!m) {
      return undefined; // a file outside any package -> no single scope
    }
    scopes.add(m[1]);
  }
  return scopes.size === 1 ? [...scopes][0] : undefined;
}

/** Insert scope into a Conventional Commit header if the header has none. Otherwise leave the message untouched. */
export function applyScope(message: string, scope: string | undefined): string {
  if (!scope) {
    return message;
  }
  const nl = message.indexOf("\n");
  const header = nl === -1 ? message : message.slice(0, nl);
  const rest = nl === -1 ? "" : message.slice(nl);
  const m = header.match(/^(\w+)(\([^)]*\))?(!?): (.+)$/);
  if (!m || m[2]) {
    return message; // not a conventional header, or scope already present -> respect the draft
  }
  return `${m[1]}(${scope})${m[3]}: ${m[4]}${rest}`;
}

/**
 * Guarantee the ticket ID appears in the message. The model is asked (via a hint) to
 * place it per the user's convention; if it's already present we respect that placement.
 * Only when it's entirely absent do we append a `Refs:` footer — the enforcement
 * philosophy applied to ticket IDs: don't trust the hint, guarantee the outcome.
 */
export function applyTicket(message: string, ticket: string | undefined): string {
  if (!ticket || message.includes(ticket)) {
    return message;
  }
  return `${message.trimEnd()}\n\nRefs: ${ticket}`;
}

const COMMITLINT_CONFIGS = [
  "commitlint.config.js",
  "commitlint.config.cjs",
  "commitlint.config.mjs",
  "commitlint.config.ts",
  ".commitlintrc",
  ".commitlintrc.js",
  ".commitlintrc.cjs",
  ".commitlintrc.json",
  ".commitlintrc.yml",
  ".commitlintrc.yaml",
];

/** Only enforce when the repo actually uses commitlint. */
export function hasCommitlint(cwd: string): boolean {
  if (COMMITLINT_CONFIGS.some((f) => fs.existsSync(path.join(cwd, f)))) {
    return true;
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8"));
    return pkg.commitlint !== undefined;
  } catch {
    return false;
  }
}

export async function getStagedDiff(cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("git", ["diff", "--staged", "--no-color"], {
    cwd,
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout.length > 60000 ? stdout.slice(0, 60000) + "\n...[truncated]" : stdout;
}

export async function getBranch(cwd: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd });
    return stdout.trim();
  } catch {
    return "";
  }
}

export async function getStagedFiles(cwd: string): Promise<string[]> {
  const { stdout } = await execFileAsync("git", ["diff", "--staged", "--name-only"], { cwd });
  return stdout.split("\n").map((s) => s.trim()).filter(Boolean);
}

/**
 * Pipe the message through the repo's commitlint. ok=true means it passed.
 * Resolves commitlint's JS entry from the repo and runs it with node directly —
 * avoids spawning npx.cmd on Windows (which throws EINVAL) while keeping stdin intact.
 * If commitlint isn't installed in the repo, we can't enforce, so we don't block.
 */
export function lint(cwd: string, message: string): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    let entry: string;
    try {
      const pkgPath = require.resolve("@commitlint/cli/package.json", { paths: [cwd] });
      const bin = (require(pkgPath) as { bin: string | Record<string, string> }).bin;
      const rel = typeof bin === "string" ? bin : bin.commitlint;
      entry = path.join(path.dirname(pkgPath), rel);
    } catch {
      resolve({ ok: true, output: "" });
      return;
    }
    const child = spawn(process.execPath, [entry], { cwd });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", () => resolve({ ok: true, output: "" }));
    child.on("close", (code) => resolve({ ok: code === 0, output: out.trim() }));
    child.stdin.write(message);
    child.stdin.end();
  });
}

export async function draft(apiKey: string, model: string, instructions: string, diff: string): Promise<string> {
  const prompt =
    `Write a git commit message for the staged diff below.\n\n` +
    `Convention (follow exactly):\n${instructions}\n\n` +
    `Output ONLY the commit message - no prose, no code fences.\n\n` +
    `Diff:\n${diff}`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 400,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!res.ok) {
    throw new Error(`API ${res.status}: ${await res.text()}`);
  }

  const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  const text = data.content?.find((b) => b.type === "text")?.text ?? "";
  return text.trim();
}
