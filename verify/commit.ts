/**
 * `npm run commit` — the Commitproof engine as a one-shot CLI, identical to what the
 * sparkle button does in the extension: read the staged diff, draft a message,
 * enforce it against the repo's commitlint (regenerate-until-valid), then commit.
 *
 * Uses ANTHROPIC_API_KEY from your environment. Stage something first (git add ...).
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as fs from "node:fs";
import * as path from "node:path";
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

  const { message, passed, errors, attempts } = await draftEnforced({ apiKey, model, instructions, diff, cwd, enforce, scope, ticket });

  console.log("\n--- generated commit message ---\n" + message + "\n--------------------------------");

  if (enforce && !passed) {
    console.error("\ncommitlint not satisfied after retries:\n" + errors + "\nNOT committing — review manually.");
    process.exit(1);
  }

  const firstTry = attempts === 1;
  let status: string;
  if (!enforce) {
    status = "\n(enforce off — no commitlint in this repo)";
  } else if (firstTry) {
    status = "\nfirst-try pass: YES";
  } else {
    status = "\nfirst-try pass: NO (took " + attempts + " drafts)";
  }
  console.log(status);

  await execFileAsync("git", ["commit", "-m", message], { cwd });
  console.log("Committed ✔  (run `git log -1` to see it)");

  appendDogfoodLog(cwd, message.split("\n")[0], enforce ? firstTry : null);
  console.log("Logged to DOGFOOD-LOG.md — fill in the edit? / note columns.");
}

/** Append one row to the dogfood journal (created with a header if missing). Objective columns auto-filled; edit?/note left for the human. */
function appendDogfoodLog(cwd: string, header: string, firstTry: boolean | null) {
  const file = path.join(cwd, "DOGFOOD-LOG.md");
  const date = new Date().toISOString().slice(0, 10);
  const ft = firstTry === null ? "n/a" : firstTry ? "Y" : "N";
  if (!fs.existsSync(file)) {
    fs.writeFileSync(
      file,
      "# Dogfood log\n\nOne row per commit made through `npm run commit`. first-try is auto-filled; edit? and note are yours.\n\n" +
        "| date | first-try | edit? | header | note |\n| --- | --- | --- | --- | --- |\n"
    );
  }
  fs.appendFileSync(file, `| ${date} | ${ft} | ? | ${header.replace(/\|/g, "\\|")} |  |\n`);
}

main().catch((e) => {
  console.error("commit error:", (e as Error).message);
  process.exit(1);
});
