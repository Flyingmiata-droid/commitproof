import * as assert from "node:assert";
import {
  draftEnforced,
  ticketFromBranch,
  scopeFromFiles,
  applyScope,
  applyTicket,
  type LintFn,
} from "../src/core";

let failures = 0;
function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`  ok - ${name}`))
    .catch((e) => {
      failures++;
      console.error(`  FAIL - ${name}\n    ${(e as Error).message}`);
    });
}

// A lint stub that passes only when the message starts with "feat" or "fix".
const stubLint: LintFn = async (_cwd, message) =>
  /^(feat|fix)/.test(message)
    ? { ok: true, output: "" }
    : { ok: false, output: "type-enum: type must be one of [feat, fix]" };

const baseOpts = {
  apiKey: "x",
  model: "m",
  instructions: "i",
  diff: "d",
  cwd: "/tmp",
  enforce: true,
};

(async () => {
  // --- ticketFromBranch ---
  await test("ticket: feature/JIRA-123-foo -> JIRA-123", () =>
    assert.strictEqual(ticketFromBranch("feature/JIRA-123-foo"), "JIRA-123"));
  await test("ticket: no id -> undefined", () =>
    assert.strictEqual(ticketFromBranch("main"), undefined));

  // --- scopeFromFiles ---
  await test("scope: unanimous packages/api -> api", () =>
    assert.strictEqual(scopeFromFiles(["packages/api/a.ts", "packages/api/b.ts"]), "api"));
  await test("scope: mixed packages -> undefined", () =>
    assert.strictEqual(scopeFromFiles(["packages/api/a.ts", "packages/web/b.ts"]), undefined));
  await test("scope: file outside a package -> undefined", () =>
    assert.strictEqual(scopeFromFiles(["packages/api/a.ts", "README.md"]), undefined));
  await test("scope: empty -> undefined", () =>
    assert.strictEqual(scopeFromFiles([]), undefined));

  // --- applyScope ---
  await test("applyScope: inserts when absent", () =>
    assert.strictEqual(applyScope("feat: add thing", "api"), "feat(api): add thing"));
  await test("applyScope: respects existing scope", () =>
    assert.strictEqual(applyScope("feat(web): add thing", "api"), "feat(web): add thing"));
  await test("applyScope: preserves body", () =>
    assert.strictEqual(applyScope("fix: x\n\nbody", "api"), "fix(api): x\n\nbody"));
  await test("applyScope: leaves non-conventional header alone", () =>
    assert.strictEqual(applyScope("random message", "api"), "random message"));

  // --- applyTicket ---
  await test("applyTicket: appends footer when absent", () =>
    assert.strictEqual(applyTicket("feat: add thing", "JIRA-123"), "feat: add thing\n\nRefs: JIRA-123"));
  await test("applyTicket: respects ticket already placed in header", () =>
    assert.strictEqual(applyTicket("feat: JIRA-123 add thing", "JIRA-123"), "feat: JIRA-123 add thing"));
  await test("applyTicket: respects ticket already placed in body", () =>
    assert.strictEqual(applyTicket("feat: x\n\nCloses JIRA-123", "JIRA-123"), "feat: x\n\nCloses JIRA-123"));
  await test("applyTicket: no ticket -> unchanged", () =>
    assert.strictEqual(applyTicket("feat: x", undefined), "feat: x"));

  // --- enforcement loop (the moat) ---
  await test("loop: converges when a later attempt passes", async () => {
    let n = 0;
    const draftFn = async () => (++n < 3 ? "chore: bad" : "feat: good"); // bad, bad, good
    const r = await draftEnforced(baseOpts, draftFn, stubLint);
    assert.strictEqual(r.passed, true);
    assert.strictEqual(r.message, "feat: good");
    assert.strictEqual(n, 3);
  });

  await test("loop: fails after MAX_ATTEMPTS when never valid", async () => {
    let n = 0;
    const draftFn = async () => {
      n++;
      return "chore: always bad";
    };
    const r = await draftEnforced(baseOpts, draftFn, stubLint);
    assert.strictEqual(r.passed, false);
    assert.strictEqual(n, 3);
    assert.match(r.errors, /type-enum/);
  });

  await test("loop: enforce=false returns first draft unchecked", async () => {
    let n = 0;
    const draftFn = async () => {
      n++;
      return "chore: bad";
    };
    const r = await draftEnforced({ ...baseOpts, enforce: false }, draftFn, stubLint);
    assert.strictEqual(r.passed, true);
    assert.strictEqual(n, 1);
  });

  await test("loop: scope injected before lint", async () => {
    const draftFn = async () => "feat: x";
    const r = await draftEnforced({ ...baseOpts, scope: "api" }, draftFn, stubLint);
    assert.strictEqual(r.message, "feat(api): x");
  });

  await test("loop: ticket injected before lint", async () => {
    const draftFn = async () => "feat: x";
    const r = await draftEnforced({ ...baseOpts, ticket: "JIRA-123" }, draftFn, stubLint);
    assert.strictEqual(r.message, "feat: x\n\nRefs: JIRA-123");
  });

  console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})();
