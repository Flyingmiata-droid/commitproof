/**
 * Adversarial live verify — a deliberately tight convention designed to make
 * the model slip on the FIRST try, so the regenerate-until-valid loop (the moat)
 * is actually exercised against a real model.
 *
 * The trap: the staged diff literally ADDS a feature, but the rules forbid the
 * word "add", force type `fix`, and cap the header at 32 chars. A first draft
 * will usually violate at least one rule; the loop feeds the error back and the
 * model must recover.
 *
 * Run:  npm run verify:adversarial      (STICKLER_MOCK=1 for a key-free self-test)
 * The key is read from the environment and never printed.
 */
import { draft, draftEnforced, type DraftFn, type LintFn } from "../src/core";

const RUNS = 10;
const MODEL = process.env.STICKLER_MODEL || "claude-sonnet-4-6";

const INSTRUCTIONS =
  "Write a single-line Conventional Commit header. STRICT RULES:\n" +
  "1. type MUST be `fix` (not feat).\n" +
  "2. the ENTIRE header must be 32 characters or fewer.\n" +
  "3. imperative mood, lower-case first word, no trailing period.\n" +
  "4. the word 'add' (and 'added'/'adds') is BANNED.\n" +
  "Output ONLY the header — one line, no body, no code fences.";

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

/** The tight adversarial convention, as an injectable lint function. */
function adversarial(_cwd: string, message: string): Promise<{ ok: boolean; output: string }> {
  const header = message.split("\n")[0];
  const errs: string[] = [];
  if (!/^fix(\([a-z0-9.\-]+\))?: .+$/.test(header)) {
    errs.push("type must be `fix` and header `fix(scope): subject`");
  }
  if (header.length > 32) {
    errs.push(`header is ${header.length} chars (max 32)`);
  }
  const subject = header.replace(/^[^:]*:\s*/, "");
  if (/^[A-Z]/.test(subject)) {
    errs.push("subject must not start with an upper-case letter");
  }
  if (/\.$/.test(subject)) {
    errs.push("subject must not end with a period");
  }
  if (/\badd(s|ed)?\b/i.test(header)) {
    errs.push("the word 'add' is banned");
  }
  return Promise.resolve(errs.length ? { ok: false, output: errs.join("; ") } : { ok: true, output: "" });
}

let mockCalls = 0;
const mockDraftRecovering: DraftFn = async () =>
  ++mockCalls % 3 === 0 ? "fix(auth): block brute force" : "feat(auth): add account lockout after failures";

async function main() {
  const mock = process.env.STICKLER_MOCK === "1";
  const apiKey = process.env.ANTHROPIC_API_KEY || "";
  if (!mock && !apiKey) {
    console.error("No ANTHROPIC_API_KEY in environment. Set it, open a new terminal, and retry.");
    process.exit(2);
  }

  const draftFn: DraftFn = mock ? mockDraftRecovering : draft;
  const lintFn: LintFn = adversarial;

  const bad = await adversarial("", "this is not a commit message");
  if (bad.ok) {
    console.error("Preflight FAILED: validator accepted garbage. Aborting.");
    process.exit(3);
  }
  console.log(
    `Adversarial convention: type=fix, header<=32, no 'add'.\n` +
      `Model: ${mock ? "MOCK" : MODEL}\nExpect first-try to FAIL often; final must stay ${RUNS}/${RUNS}.\n`
  );

  let firstTry = 0;
  let final = 0;
  let recoveries = 0;
  for (let i = 1; i <= RUNS; i++) {
    const m1 = await draftFn(apiKey, MODEL, INSTRUCTIONS, SAMPLE_DIFF);
    const ft = (await lintFn("", m1)).ok;
    if (ft) firstTry++;

    const r = await draftEnforced(
      { apiKey, model: MODEL, instructions: INSTRUCTIONS, diff: SAMPLE_DIFF, cwd: "", enforce: true },
      draftFn,
      lintFn
    );
    if (r.passed) final++;
    if (!ft && r.passed) recoveries++;
    console.log(
      `#${String(i).padStart(2)}  first-try:${ft ? "PASS" : "fail"}  final:${r.passed ? "PASS" : "FAIL"}  (${r.message.split("\n")[0].length}c) | ${r.message.split("\n")[0]}`
    );
  }

  console.log(`\nfirst-try compliance : ${firstTry}/${RUNS}  (low is expected — that's the point)`);
  console.log(`loop recoveries      : ${recoveries}/${RUNS}  <- first-try failures the loop rescued`);
  console.log(`final (enforced)     : ${final}/${RUNS}  <- the moat: must be ${RUNS}/${RUNS}`);
  process.exit(final === RUNS ? 0 : 1);
}

main().catch((e) => {
  console.error("verify:adversarial error:", (e as Error).message);
  process.exit(1);
});
