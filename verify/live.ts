/**
 * Live verify — runs against the REAL Anthropic API using the key in your
 * environment (ANTHROPIC_API_KEY). Proves the moat end-to-end:
 *   - first-try: does the model alone produce a spec-compliant message?
 *   - final: does the enforce loop GUARANTEE compliance (regenerate-until-valid)?
 *
 * Run:  npm run verify:live
 * The key is read from the environment; it is never printed.
 *
 * Set STICKLER_MOCK=1 to exercise the harness without an API key (CI/self-test).
 */
import { draft, draftEnforced, applyScope, type DraftFn, type LintFn } from "../src/core";

const RUNS = 10;
const MODEL = process.env.STICKLER_MODEL || "claude-sonnet-4-6";
const SCOPE = "auth";

const INSTRUCTIONS =
  "Follow Conventional Commits strictly: `type(scope): subject`. " +
  "type is one of feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert. " +
  "Subject is imperative mood, lower-case first word, no trailing period, header <= 72 chars. " +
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

/** Strict Conventional Commits check — mirrors @commitlint/config-conventional's main rules. */
function strictConventional(_cwd: string, message: string): Promise<{ ok: boolean; output: string }> {
  const header = message.split("\n")[0];
  const errs: string[] = [];
  const re = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9.\-]+\))?(!)?: .+$/;
  if (!re.test(header)) {
    errs.push("header must be `type(scope): subject` with a valid type");
  }
  if (header.length > 72) {
    errs.push(`header is ${header.length} chars (max 72)`);
  }
  const subject = header.replace(/^[^:]*:\s*/, "");
  if (/^[A-Z]/.test(subject)) {
    errs.push("subject must not start with an upper-case letter");
  }
  if (/\.$/.test(subject)) {
    errs.push("subject must not end with a period");
  }
  return Promise.resolve(errs.length ? { ok: false, output: errs.join("; ") } : { ok: true, output: "" });
}

const mockDraft: DraftFn = async () => "Added account lockout."; // deliberately non-conforming first
let mockCalls = 0;
const mockDraftRecovering: DraftFn = async () => (++mockCalls % 3 === 0 ? "feat(auth): lock account after 5 failed logins" : "Added account lockout.");

async function main() {
  const mock = process.env.STICKLER_MOCK === "1";
  const apiKey = process.env.ANTHROPIC_API_KEY || "";
  if (!mock && !apiKey) {
    console.error("No ANTHROPIC_API_KEY in environment. Set it, open a new terminal, and retry.");
    process.exit(2);
  }

  const draftFn: DraftFn = mock ? mockDraftRecovering : draft;
  const lintFn: LintFn = strictConventional;

  // Preflight: prove the validator actually rejects garbage (guards against a no-op check).
  const bad = await strictConventional("", "this is not a commit message at all");
  if (bad.ok) {
    console.error("Preflight FAILED: validator accepted garbage. Aborting.");
    process.exit(3);
  }
  console.log(`Preflight ok — strict validator rejects bad input.\nModel: ${mock ? "MOCK" : MODEL}\nScope injected: ${SCOPE}\n`);

  let firstTry = 0;
  let final = 0;
  for (let i = 1; i <= RUNS; i++) {
    // first-try: one draft, no regeneration
    let m1 = await draftFn(apiKey, MODEL, INSTRUCTIONS, SAMPLE_DIFF);
    m1 = applyScope(m1, SCOPE);
    const ft = (await lintFn("", m1)).ok;
    if (ft) firstTry++;

    // final: the enforce loop (the moat)
    const r = await draftEnforced(
      { apiKey, model: MODEL, instructions: INSTRUCTIONS, diff: SAMPLE_DIFF, cwd: "", enforce: true, scope: SCOPE },
      draftFn,
      lintFn
    );
    if (r.passed) final++;
    const scoped = /\([a-z0-9.\-]+\)/.test(r.message.split("\n")[0]);
    console.log(
      `#${String(i).padStart(2)}  first-try:${ft ? "PASS" : "fail"}  final:${r.passed ? "PASS" : "FAIL"}  scope:${scoped ? "yes" : "no"}  | ${r.message.split("\n")[0]}`
    );
  }

  console.log(`\nfirst-try compliance: ${firstTry}/${RUNS}`);
  console.log(`final (enforced)    : ${final}/${RUNS}   <- the moat: must be ${RUNS}/${RUNS}`);
  process.exit(final === RUNS ? 0 : 1);
}

main().catch((e) => {
  console.error("verify:live error:", (e as Error).message);
  process.exit(1);
});
