# AGENTS.md

Shared instructions for every coding agent working on this repo (Claude Code, Antigravity, others).
Read this first, then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before changing code.

## Project

PDF Workbench: PDF tools that run 100% on the user's device. Nothing is uploaded, and the app
makes no network requests at runtime. Target users handle French administrative paperwork. The UI
is in English, French and Vietnamese. Scope and priorities are in [docs/ROADMAP.md](docs/ROADMAP.md).

- Plain JavaScript (ES modules) with Vite 5. No UI framework, no TypeScript.
- Main libraries: `pdf-lib` (pinned to 1.17.1, do not upgrade casually), `pdfjs-dist` 4.10 (legacy
  ESM build, runs in a Web Worker), `tesseract.js` (OCR), `jsqr`.
- Node >= 20 (`.nvmrc`: 22).

## Commands

```bash
npm install
npm run dev          # dev server, http://localhost:5173
npm run lint         # ESLint, must pass
npm run build        # dist/pdf-workbench-v<version>.html (single file, no OCR)
npm run build:ocr    # dist-ocr/ single file with offline OCR (~17 MB)
npm run build:pwa    # dist-pwa/ (full PWA, with OCR)
npm test             # Playwright e2e: builds the PWA and serves it on port 4173
npx playwright test tests/split.spec.js   # one spec
```

First test run needs `npx playwright install chromium`. Set `PW_CHROME=<path>` to use an installed
Chrome instead.

## Three builds, one codebase

Every change must work in all three builds:

| Build | Runs from | Notes |
|---|---|---|
| Single-file HTML (`build`) | `file://`, offline | No service worker, no OCR. Everything is inlined. |
| Single-file + OCR (`build:ocr`) | `file://`, offline | `__INLINE_OCR__` is true; OCR assets come from `virtual:inline-ocr`. |
| PWA (`build:pwa`) | HTTPS | `__PWA__` is true. Has a strict CSP that blocks external hosts. |

- Never add a CDN, remote font, analytics or any runtime fetch to an external host.
- Do not use `eval` or `new Function` (CSP).
- Gate build-specific code with the `__PWA__`, `__INLINE_OCR__` and `__VERSION__` globals.

## Code layout and rules

- `src/core/`: logic only, never touches the DOM UI.
- `src/ui/`: interface modules.
- `src/tools/`: one file per tool in the right panel; register it in `src/tools/index.js`.
- Tools use only `ctx` (`src/ui/context.js`). They do not import UI modules directly.
- All visible text goes through `t('key')` from `src/core/i18n.js` (dictionary in
  `src/core/i18n-dict.js`). Add every new key in **en, fr and vi**; `npm run lint` verifies key
  parity across all locales. Text in `index.html` uses `data-i18n` / `data-i18n-title`.
- Tool panel conventions (`data-opt`, `data-action`, `data-needs`, `data-show`) and the overlay
  model are described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Follow them; do not invent
  parallel mechanisms.
- Overlay coordinates are normalised 0..1 against the page as displayed (rotation included).
  Test rotated and cropped pages when touching overlays, export or the editor.
- Redaction must really remove content. Never weaken the pdf.js verification or the fallback to
  rasterising the page.
- Never persist passwords. Keep user files in memory or the user's own IndexedDB only.
- Mobile matters: check touch and narrow layouts (`src/ui/mobile.js`, the `mobile` test project).
- Style: 2 spaces, LF, UTF-8, final newline (`.editorconfig`). Unused args start with `_`.
- Prefer no new dependencies. If one is needed, it must work offline and be inlinable, and its
  licence goes into `THIRD_PARTY_LICENSES.md` / `src/licenses.txt` (`scripts/gen-licenses.mjs`).

## Tests

- Add or update a Playwright spec in `tests/` for every feature or bug fix. Fixtures go in
  `tests/fixtures/`, shared helpers in `tests/helpers.js`.
- Before saying a change is done, run `npm run lint` and the relevant specs. Report failures
  honestly, with output.

## Language

- The user speaks Vietnamese. Answer the user in Vietnamese.
- Code, new code comments and commit messages: English.
- `README.md`, `CHANGELOG.md` and `docs/` are written in Vietnamese; keep them in Vietnamese.

## Git

- Never commit to `main` directly and never merge into it. Work on a `feature/*` branch made from
  `main`; changes reach `main` only through a pull request that a human merges.
- Commit identity: always commit as `haidangvu79 <71771738+haidangvu79@users.noreply.github.com>`
  (never `hvu-amintella` or a work email). Keep `git config --local user.name` and `user.email`
  set accordingly (shared across all worktrees).
- Mark which agent made a commit with a trailer at the end of the message, after a blank line:
  - Antigravity: `Assisted-by: Antigravity`
  - Claude Code: the `Co-Authored-By: Claude ...` line it adds already does this.
- Never amend, rebase published commits or force-push. Add new commits.
- Commit or push only when the user asks.
- Commit messages follow Conventional Commits: `feat(scope): ...`, `fix(...)`, `perf(...)`,
  `style:`, `docs:`, `ci:`, `chore:`.
- Notable changes go into `CHANGELOG.md` (Keep a Changelog, SemVer). Releases bump `version` in
  `package.json` and are tagged `vX.Y.Z`; CI then publishes the GitHub Release.

## Several agents at once

- `CLAUDE.md` imports `@AGENTS.md` so Claude Code and Antigravity share one source of truth.
- When running concurrently, each agent **must** use its own `git worktree` placed **outside**
  the repo (and outside OneDrive), e.g. `git worktree add C:\wt\pdfworkbench-<name> -b feature/<name> main`.
  Do not place worktrees inside `.claude/worktrees/` (avoid ESLint / Vite watcher interference),
  and never run `git checkout` inside a directory another agent is using.
- Split work by tool or module. Before editing, tell the user briefly what you own and which
  files you will touch. Do not modify `package.json` / `package-lock.json` concurrently across
  agents — ask the user first.
- High-conflict shared files — keep edits append-only and in a separate commit:
  - `src/core/i18n-dict.js`: group keys by tool (`// <tool>`) and append to the end of `en`,
    `fr`, and `vi`.
  - `src/style.css`: append new tool styles as a commented section at the end of the file.
  - `src/tools/index.js`: one tool per line; append new imports and entries at the end.
  - `CHANGELOG.md`: add entries under `## [Unreleased]`.
- Ports (never use `1420`, reserved for Tauri; never stop processes you did not start):
  - Antigravity: dev `5173`, Playwright `4173`.
  - Claude Code: dev `5174` (`npx vite --port 5174 --strictPort`), Playwright `4174`.
  - Playwright port env: PowerShell `$env:PW_PORT=4174; npm test`, Git Bash `PW_PORT=4174 npm test`.
    Server reuse is off by default so `dist-pwa` always rebuilds; set `PW_REUSE=1` only when
    intentionally reusing a live preview server.
- Cross-review only high-risk PRs (redaction, PDF export, rotated/cropped overlays, CSP, or
  3-build compatibility). Review read-only with `git diff main...<branch>`; if you need to run
  specs on another agent's branch, use a temporary detached worktree
  (`git worktree add --detach C:\wt\review-<name> <branch>`) and remove it afterwards.
