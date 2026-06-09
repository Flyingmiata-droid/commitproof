/**
 * Real-commitlint integration verify — exercises the ACTUAL `npx commitlint`
 * shell-out in core.lint(), not an in-process stand-in. This is the shipped
 * enforcement path: drafted message -> piped to commitlint -> regenerate on fail.
 *
 * Requires commitlint installed:  npm install   (adds @commitlint/cli + config-conventional)
 * Run:  npm run verify:commitlint        (STICKLER_MOCK=1 for a key-free self-test)
 * The key is read from the environment and never printed.
 */
import * as path from "node:path";
import { draft, draftEnforced, lint, type DraftFn } from "../src/core";

const RUNS = 10;
const MODEL = process.env.STICKLER_MODEL || "claude-sonnet-4-6";
const FIXTURE = path.join(process.cwd(), "verify", "fixture"); // holds commitlint.config.cjs

const INSTRUCTIONS =
  "Follow Conventional Commits: `type(scope): subject`. " +
  "type is one of feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert. " +
  "Subject imperative, lower-case first word, no trailing period. " +
  "Output ONLY the commit message, no prose or code fences.";

const SAMPLE_DIFF = `diff --git a/src/auth.ts b/src/auth.ts
index 1234567..89abcde 100644
--- a/src/auth.ts
+++ b/src/auth.ts
@@ -10,6 +10,9 @@ export function login(user: string, pass: string) {
   if (!user || !pass) {
     throw new Error("missing credentials");
   }
+  if (failedAttempts(user) > 5) {
+    throw new Error("account locked");
+  }
   return createSession(user);
 }`;

let mockCalls = 0;
const mockDraftRecovering: DraftFn = async () =>
  ++mockCalls % 3 === 0 ? "feat(auth): lock account after failed logins" : "Added account lockout"; // bad: capital + no type

async function main() {
  const mock = process.env.STICKLER_MOCK === "1";
  const apiKey = process.env.ANTHROPIC_API_KEY || "";
  if (!mock && !apiKey) {
    console.error("No ANTHROPIC_API_KEY in environment. Set it, open a new terminal, and retry.");
    process.exit(2);
  }

  const draftFn: DraftFn = mock ? mockDraftRecovering : draft;

  // Preflight: prove REAL commitlint is actually running in FIXTURE.
  // core.lint() falls back to ok:true if the binary errors — so we must confirm a
  // known-bad message FAILS and a known-good one PASSES, or the whole test is a no-op.
  const badPre = await lint(FIXTURE, "Added account lockout"); // no type, capitalised -> must fail
  const goodPre = await lint(FIXTURE, "feat: lock account after failed logins"); // must pass
  if (badPre.ok || !goodPre.ok) {
    console.error(
      "Preflight FAILED — real commitlint is not running.\n" +
        `  bad-message ok=${badPre.ok} (want false), good-message ok=${goodPre.ok} (want true)\n` +
        "  Fix: run `npm install` in this folder so @commitlint/cli is present, then retry."
    );
    process.exit(3);
  }
  console.log(`Preflight ok — real commitlint validates in ${path.relative(process.cwd(), FIXTURE)}.\nModel: ${mock ? "MOCK" : MODEL}\n`);

  let firstTry = 0;
  let final = 0;
  let recoveries = 0;
  for (let i = 1; i <= RUNS; i++) {
    const m1 = await draftFn(apiKey, MODEL, INSTRUCTIONS, SAMPLE_DIFF);
    const ft = (await lint(FIXTURE, m1)).ok;
    if (ft) firstTry++;

    const r = await draftEnforced(
      { apiKey, model: MODEL, instructions: INSTRUCTIONS, diff: SAMPLE_DIFF, cwd: FIXTURE, enforce: true },
      draftFn,
      lint // <- the REAL shell-out to npx commitlint
    );
    if (r.passed) final++;
    if (!ft && r.passed) recoveries++;
    console.log(
      `#${String(i).padStart(2)}  first-try:${ft ? "PASS" : "fail"}  final:${r.passed ? "PASS" : "FAIL"}  | ${r.message.split("\n")[0]}`
    );
  }

  console.log(`\nfirst-try (real commitlint): ${firstTry}/${RUNS}`);
  console.log(`loop recoveries            : ${recoveries}/${RUNS}`);
  console.log(`final (enforced)           : ${final}/${RUNS}   <- the moat via real commitlint: must be ${RUNS}/${RUNS}`);
  process.exit(final === RUNS ? 0 : 1);
}

main().catch((e) => {
  console.error("verify:commitlint error:", (e as Error).message);
  process.exit(1);
});
