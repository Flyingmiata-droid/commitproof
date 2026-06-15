/**
 * Haiku-vs-Sonnet eval — decides the default drafting model.
 *
 * The enforce loop GUARANTEES final compliance for any model (that's the moat),
 * so "final" is not the deciding metric — it's first-try quality and how many
 * drafts each model needs to converge. If Haiku's first-try rate is close to
 * Sonnet's, switch the default: Haiku is ~10x cheaper for BYO users.
 *
 * Run:  npm run eval:haiku
 * Reads ANTHROPIC_API_KEY from the environment; never prints it.
 * Set STICKLER_MOCK=1 to smoke-test the harness with no key.
 */
import { draft, draftEnforced, applyScope, type DraftFn, type LintFn } from "../src/core";

const RUNS = Number(process.env.EVAL_RUNS || 8);
const MODELS = [
  { label: "haiku ", id: "claude-haiku-4-5-20251001" },
  { label: "sonnet", id: "claude-sonnet-4-6" },
];

const INSTRUCTIONS =
  "Follow Conventional Commits strictly: `type(scope): subject`. " +
  "type is one of feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert. " +
  "Subject is imperative mood, lower-case first word, no trailing period, header <= 72 chars. " +
  "Output ONLY the commit message, no prose or code fences.";

// A spread of realistic diffs so quality is tested on variety, not one easy case.
const CASES: Array<{ name: string; scope: string; diff: string }> = [
  {
    name: "auth lockout",
    scope: "auth",
    diff: `diff --git a/src/auth.ts b/src/auth.ts
@@ export function login(user, pass) {
+  if (failedAttempts(user) > 5) {
+    throw new Error("account locked");
+  }
   return createSession(user);`,
  },
  {
    name: "fix null deref",
    scope: "api",
    diff: `diff --git a/src/api/handler.ts b/src/api/handler.ts
@@ function handle(req) {
-  const id = req.body.id;
+  const id = req.body?.id;
+  if (!id) return res.status(400).end();`,
  },
  {
    name: "docs readme",
    scope: "docs",
    diff: `diff --git a/README.md b/README.md
@@
+## Install
+\`npm i\`
+Run \`npm run commit\` to draft an enforced message.`,
  },
  {
    name: "perf cache",
    scope: "core",
    diff: `diff --git a/src/core/resolve.ts b/src/core/resolve.ts
@@ function resolve(path) {
-  return fs.readFileSync(path);
+  if (cache.has(path)) return cache.get(path);
+  const v = fs.readFileSync(path);
+  cache.set(path, v);
+  return v;`,
  },
];

/** Strict Conventional Commits check — mirrors config-conventional's main rules (same as verify:live). */
function strictConventional(_cwd: string, message: string): Promise<{ ok: boolean; output: string }> {
  const header = message.split("\n")[0];
  const errs: string[] = [];
  const re = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9.\-]+\))?(!)?: .+$/;
  if (!re.test(header)) errs.push("bad header shape/type");
  if (header.length > 72) errs.push(`header ${header.length}>72`);
  const subject = header.replace(/^[^:]*:\s*/, "");
  if (/^[A-Z]/.test(subject)) errs.push("subject capitalized");
  if (/\.$/.test(subject)) errs.push("trailing period");
  return Promise.resolve(errs.length ? { ok: false, output: errs.join("; ") } : { ok: true, output: "" });
}

let mockCalls = 0;
const mockDraft: DraftFn = async () => (++mockCalls % 3 === 0 ? "feat: do the thing" : "Did the thing.");

async function evalModel(id: string, label: string, apiKey: string, mock: boolean, lintFn: LintFn) {
  const draftFn: DraftFn = mock ? mockDraft : draft;
  let firstTry = 0;
  let final = 0;
  let totalAttempts = 0;
  const samples: string[] = [];

  for (let i = 0; i < RUNS; i++) {
    const c = CASES[i % CASES.length];
    // first-try: single draft, no regeneration
    let m1 = applyScope(await draftFn(apiKey, id, INSTRUCTIONS, c.diff), c.scope);
    const ft = (await lintFn("", m1)).ok;
    if (ft) firstTry++;
    if (samples.length < CASES.length) samples.push(`${ft ? "✓" : "✗"} ${m1.split("\n")[0]}`);

    // final: the enforce loop
    const r = await draftEnforced(
      { apiKey, model: id, instructions: INSTRUCTIONS, diff: c.diff, cwd: "", enforce: true, scope: c.scope },
      draftFn,
      lintFn
    );
    if (r.passed) final++;
    totalAttempts += r.attempts;
  }

  return { label, firstTry, final, avgAttempts: totalAttempts / RUNS, samples };
}

async function main() {
  const mock = process.env.STICKLER_MOCK === "1";
  const apiKey = process.env.ANTHROPIC_API_KEY || "";
  if (!mock && !apiKey) {
    console.error("No ANTHROPIC_API_KEY in environment. Set it, open a new terminal, and retry.");
    process.exit(2);
  }
  const lintFn: LintFn = strictConventional;

  const bad = await strictConventional("", "not a commit message");
  if (bad.ok) { console.error("Preflight FAILED: validator accepted garbage."); process.exit(3); }
  console.log(`Preflight ok. ${mock ? "MOCK" : "REAL"} run, ${RUNS} drafts/model across ${CASES.length} diffs.\n`);

  const results = [];
  for (const m of MODELS) {
    const r = await evalModel(mock ? "mock" : m.id, m.label, apiKey, mock, lintFn);
    results.push(r);
    console.log(`── ${m.label.trim()} ──`);
    console.log(`  first-try compliance : ${r.firstTry}/${RUNS}`);
    console.log(`  final (enforced)     : ${r.final}/${RUNS}   <- moat: must be ${RUNS}/${RUNS}`);
    console.log(`  avg drafts to pass   : ${r.avgAttempts.toFixed(2)}`);
    console.log(`  samples:`);
    r.samples.forEach((s) => console.log(`    ${s}`));
    console.log("");
  }

  const [h, s] = results;
  const gap = s.firstTry - h.firstTry;
  console.log("── verdict ──");
  if (h.final !== RUNS || s.final !== RUNS) {
    console.log("  Enforce loop did NOT reach 100% for a model — investigate before trusting first-try numbers.");
  } else if (gap <= 1) {
    console.log(`  Haiku first-try within ${gap} of Sonnet AND both enforce to ${RUNS}/${RUNS}. SWITCH default to Haiku (~10x cheaper).`);
  } else {
    console.log(`  Sonnet leads first-try by ${gap}. Keep Sonnet default; revisit if cost matters more than draft polish.`);
  }
  process.exit(0);
}

main().catch((e) => { console.error("eval:haiku error:", (e as Error).message); process.exit(1); });
