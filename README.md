# Stickler

**Copilot ignores your commit instructions. Stickler enforces them.**

AI-drafted git commit messages that obey your team's convention — Conventional Commits, custom scopes, banned words. Reads your staged diff, drafts a message that follows the rules you set, validates it against your repo's commitlint config, and regenerates until it passes — then drops it in the Source Control box.

> Status: v0.0.1 spike — generate + enforce. The enforcement loop (validate against `commitlint`, regenerate-until-valid) is the moat and is wired in.

## Use

1. Set `stickler.apiKey` (or export `ANTHROPIC_API_KEY`).
2. Edit `stickler.instructions` to your convention.
3. Stage changes, click the sparkle in the Source Control title bar (or run **Stickler: Generate Commit Message**).

If your repo has a commitlint config, Stickler validates each draft against it and regenerates (up to 3x) until the message passes. No commitlint config → it just drafts.

## Settings

- `stickler.apiKey` — Anthropic API key (blank → `ANTHROPIC_API_KEY`).
- `stickler.model` — default `claude-sonnet-4-6`.
- `stickler.instructions` — your commit convention. Stickler obeys it.
- `stickler.enforce` — validate against commitlint + regenerate-until-valid (default `true`).

## Develop

```bash
npm install
npm run compile   # tsc -> out/
```

Press `F5` to launch the Extension Development Host.

## Roadmap

- **Done** — commitlint validation + regenerate-until-valid loop (the moat).
- **Next** — ticket ID from branch name, scope from changed package paths.
- **Pro** — team-shared config sync, hosted inference (no key), CI hook that rejects off-spec commits.
