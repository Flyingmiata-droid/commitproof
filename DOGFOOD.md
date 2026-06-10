# Dogfooding Commitproof — terminal loop

**Goal (from `Goals.md`):** use Commitproof for every commit on its own repo for one week, with **zero manual rewrites**. That proves it solves a *daily* friction, not a one-time curiosity.

This is the **terminal** workflow — no VS Code, no F5, no Extension Dev Host, no sparkle button. `npm run commit` is the exact same engine the button runs (read staged diff -> draft -> enforce against commitlint -> regenerate-until-valid -> commit), just driven from the shell.

The repo already has a root `commitlint.config.cjs`, so the enforcement loop actually engages on your own commits. commitlint is installed. The repo is already a git repo.

---

## One-time check: the key must be in the terminal

`npm run commit` reads **`ANTHROPIC_API_KEY` from the environment** (not the VS Code setting). Confirm it's there:

```powershell
cd C:\Users\nkrum\Documents\Claude\Projects\IDE\stickler
echo $env:ANTHROPIC_API_KEY
```

If that prints nothing, set it for the session (or permanently via System env vars) and **open a new terminal** so it's picked up:

```powershell
$env:ANTHROPIC_API_KEY = "sk-ant-..."
```

---

## The daily loop

```powershell
cd C:\Users\nkrum\Documents\Claude\Projects\IDE\stickler

# 1. make a real change (you'll be editing Commitproof itself this week)
# 2. stage it
git add <files>

# 3. let Commitproof write + enforce + commit the message
npm run commit
```

What `npm run commit` prints:

- the generated commit message,
- **`first-try pass: YES / NO (took N drafts)`** — whether the model nailed your convention on the first attempt or the enforce loop had to recover,
- `Committed` — it has already committed,
- a row appended to **`DOGFOOD-LOG.md`**.

If commitlint can't be satisfied after 3 drafts it **does not commit** — it prints the errors and exits so you can look.

---

## What you record (this is the actual experiment)

Every run auto-appends a row to `DOGFOOD-LOG.md` with the date, the **first-try** result, and the header. Two columns are left for you:

- **`edit?`** — did you have to change the message after the fact? `Y`/`N`. (If `Y`, `git commit --amend` and say why in `note`.)
- **`note`** — *why* you edited: tone, wrong scope, missed the point of the change.

The two numbers that decide whether Commitproof is real:

- **First-try pass rate** — auto-captured. How often the message landed untouched.
- **Edit rate** — your `edit?` column. How often you had to override it.

> **Success bar:** ~1 week of self-commits, edit rate ~ 0. If you're editing more than ~1 in 10, that's a prompt/convention problem to fix *before* launch — and it changes the listing copy and onboarding too, so fix it first. If you almost never edit, that log **is** your launch testimonial.

---

## Known rough edges to watch for

- **Ticket id placement** — passed to the model as a hint, not enforced. On `feature/ABC-123-...` branches, check the id actually lands where your convention wants it. (The one sub-feature not yet end-to-end verified.)
- **Scope** — only auto-fills for `packages/<x>/` or `apps/<x>/` monorepo paths. This repo is flat, so expect no auto-scope here; that's correct, not a bug.
- **Big diffs** — diffs over 60k chars are truncated before the model sees them. Watch whether messages for large changes still make sense.
