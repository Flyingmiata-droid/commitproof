# Dogfooding Commitproof

**Goal:** use Commitproof for every commit on its own repo for one week, with **zero manual rewrites**. That's the success bar from `Goals.md` — it proves the tool solves a *daily* friction, not a one-time curiosity.

The repo now has a root `commitlint.config.cjs`, so Commitproof's enforcement loop actually engages on your own commits. Your API key is already set. commitlint is already installed.

---

## One-time setup

1. **Make this folder a git repo** (it isn't yet) and land a first commit so you have a baseline:

   ```powershell
   cd C:\Users\nkrum\Documents\Claude\Projects\IDE\stickler
   git init
   git add .
   git commit -m "chore: initial commit"
   ```

   (That first one is by hand — there's nothing staged for Commitproof to describe yet.)

2. **Open the stickler folder in VS Code** (`File > Open Folder` → the stickler folder). This matters: `${workspaceFolder}` in the launch config must be stickler.

---

## The daily loop

1. Press **F5** (or Run → "Run Commitproof (Extension Dev Host)"). VS Code compiles, then opens a second window — the **Extension Development Host** — with Commitproof loaded.

2. In that host window, **open the stickler folder** again if it isn't already (so you're committing to this repo).

3. Make a real change (you'll be editing Commitproof itself this week). **Stage** it in the Source Control panel.

4. Click the **sparkle icon** in the Source Control title bar, or run **Commitproof: Generate Commit Message** from the Command Palette (`Ctrl+Shift+P`).

5. Commitproof drafts → validates against commitlint → regenerates until it passes → drops the message in the commit box.

6. **Read it. Commit it. Don't silently fix it** — if you want to change it, log *why* (see below). That edit is the signal we care about.

> Tip: instead of recompiling + restarting the host every change, run `npm run watch` in a terminal. The host picks up rebuilds when you reload it (`Ctrl+R` in the host window).

---

## What to record (this is the actual experiment)

Keep a running log in `DOGFOOD-LOG.md`. One line per commit:

```
2026-06-09 | first-try pass? Y/N | did you edit it? Y/N | note
```

The two numbers that decide whether Commitproof is real:

- **First-try pass rate** — did the message land without you touching it?
- **Edit rate** — how often did you override it, and why (tone? wrong scope? missed the point of the change?).

If you're editing more than ~1 in 10, that's a prompt/convention problem to fix *before* launch. If you almost never edit, you have your launch testimonial.

---

## Known rough edges to watch for

- **Ticket id placement** — it's a hint, not enforced. If you work on `feature/ABC-123-…` branches, check the id actually lands where your convention wants it. (This is the one sub-feature not yet end-to-end verified.)
- **Scope** — only auto-fills for `packages/<x>/` or `apps/<x>/` monorepo paths. This repo is flat, so expect no auto-scope here; that's correct behavior, not a bug.
- **Big diffs** — diffs over 60k chars get truncated before the model sees them. Watch whether messages for large changes still make sense.
