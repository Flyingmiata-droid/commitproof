/**
 * `npm run commit` — the Commitproof engine as a one-shot CLI, identical to what the
 * sparkle button does in the extension: read the staged diff, draft a message,
 * enforce it against the repo's commitlint (regenerate-until-valid), then commit.
 *
 * Uses ANTHROPIC_API_KEY from your environment. Stage something first (git add ...).
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  draftEnforced,
  hasCommitlint,
  getStagedDiff,
  getBranch,
  getStagedFiles,
  ticketFromBranch,
  scopeFromFiles,
} from "../src/core";

const execFileAsync = promisify(execFile);

async function main() {
  const cwd = process.cwd();
  const apiKey = process.env.ANTHROPIC_API_KEY || "";
  if (!apiKey) {
    console.error("No ANTHROPIC_API_KEY in this terminal. Open a new terminal (so it picks up the key) and retry.");
    process.exit(2);
  }

  const diff = await getStagedDiff(cwd);
  if (!diff.trim()) {
    console.error("Nothing staged. Stage a change first:  git add <files>");
    process.exit(1);
  }

  const model = process.env.STICKLER_MODEL || "claude-sonnet-4-6";
  const enforce = hasCommitlint(cwd);
  const ticket = ticketFromBranch(await getBranch(cwd));
  const scope = scopeFromFiles(await getStagedFiles(cwd));

  let instructions =
    "Follow Conventional Commits: type(scope): subject. Imperative mood, lower-case subject, " +
    "no trailing period, header <= 72 chars. No body unless needed.";
  if (ticket) {
    instructions += `\n\nReference ticket ${ticket} in the message, placed per the convention above.`;
  }

  const flags = [
    `model ${model}`,
    `enforce ${enforce}`,
    scope ? `scope ${scope}` : "no scope",
    ticket ? `ticket ${ticket}` : "no ticket",
  ].join(", ");
  console.log(`Commitproof drafting (${flags})...`);

  const { message, passed, errors } = await draftEnforced({ apiKey, model, instructions, diff, cwd, enforce, scope });

  console.log("\n--- generated commit message ---\n" + message + "\n--------------------------------");

  if (enforce && !passed) {
    console.error("\ncommitlint not satisfied after retries:\n" + errors + "\nNOT committing — review manually.");
    process.exit(1);
  }

  await execFileAsync("git", ["commit", "-m", message], { cwd });
  console.log("\nCommitted ✔  (run `git log -1` to see it)");
}

main().catch((e) => {
  console.error("commit error:", (e as Error).message);
  process.exit(1);
});
