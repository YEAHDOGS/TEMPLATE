# TEMPLATE

Demo: [template.dogs.red](https://template.dogs.red), and [the same demo as an app](https://github.com/YEAHDOGS/TEMPLATE/releases/tag/preview-master) for Windows, macOS, Linux, Android and iOS. It is static: no accounts, no database.

The base for every DOGS app. One Svelte codebase that runs on the web, Windows, macOS, Linux, Android and iOS, with accounts, an API and a database when the app needs them.

## Make an app

```sh
gh repo create YEAHDOGS/my-app --template YEAHDOGS/TEMPLATE --private --clone
cd my-app
./start.sh        # macOS, Linux
.\start           # Windows, or double-click start.cmd
```

Setup asks a few questions, writes only what the app needs, deletes itself, then installs, commits and pushes. A plain clone or a downloaded copy works too; setup then offers to create the GitHub repository.

| Question | What it decides |
| --- | --- |
| Target platforms | Web only, or a Tauri 2 app for any mix of Android, iOS, Windows, macOS and Linux |
| Taskbar icon? | Asked for Windows, macOS and Linux. An icon in the taskbar (the menu bar on a Mac) that opens a small pop-up |
| Accounts or saved data? | Yes: Clerk sign-in, an API and a D1 database. No: a static site on Cloudflare Pages |
| Clerk publishable key | Blank makes a development Clerk app on the spot, with a link to claim it |
| Cloudflare environments | Production always, plus `staging`, `dev` or both. Every branch gets a preview whatever you pick |
| Git mode | How AI agents use Git (below) |
| GitHub repository | Owner, private or public; then it pushes `master` |

Set these environment variables once and setup stops asking for them:

| Variable | What it does |
| --- | --- |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | New apps deploy and preview from their first push. `npm run cloud -- connect` in any app says where to find them |
| `DOGS_CLERK_PUBLISHABLE_KEY` | Every new app uses the same Clerk app, so people have one DOGS account everywhere |

Answers can be piped, one per line: `node start.js < answers.txt`.

## Every change can be tried right away

Pushing a branch is enough. A minute later it is online at its own address, and for native apps the installers for each platform follow on one download page, connected to that same preview. Both are linked from the commit and the pull request.

| | Updates on | Data |
| --- | --- | --- |
| **Previews**, always on | every push to a branch | test data |
| **`dev`**, optional | every push to a branch, at one fixed address | test data |
| **`staging`**, optional | every push to `master`; you then release to production | its own |
| **`production`**, always on | every push to `master` | real |

Three environments is the most an app can have. `npm run cloud -- enable staging` (or `dev`) turns one on later.

## Keeping apps up to date

This template updates itself every Monday. Apps don't: each one stays as it is until its next change. `npm run dev` in an app says when the template has something new, `npm run template -- update` brings it in without touching the app's own work, and AI agents do that first whenever they are asked for a change.

## Git modes

How AI agents use Git in an app. Every agent commits under its own name, and `master` is the only root branch; there is no `main`.

1. **Greenfield** (default): no customers or money yet. Agents use a branch per task, then push straight to `master`. A change over 1000 lines opens a pull request instead, unless told otherwise.
2. **PR Mode**: customers and money are involved. Every change, whatever its size, goes through a pull request the owner approves. `master` is locked on GitHub.

Start in Greenfield and switch whenever the app changes stage:

```sh
npm run git:mode                  # show the current mode
npm run git:mode -- pr            # lock master, everything through pull requests
npm run git:mode -- greenfield    # back to pushing straight to master
```

The command rewrites the rules in `AGENTS.md`. On GitHub's free plan only public repositories can be locked. This repo is in Greenfield.

## What an app gets

- **Accounts**: Clerk on every platform, behind one `session` object. Returning users are on screen at first paint, sessions survive going offline, and visitors who never sign in download nothing from Clerk.
- **API and data**: one Worker serves the app and `/api/*`. Every route needs a signed-in user unless marked open, and is rate-limited. No Clerk secret to deploy, no database IDs to paste.
- **Native apps**: Tauri 2 with icons, a strict security policy, one running copy at a time, links that open the app, and an optional taskbar icon with its own pop-up.
- **Design skills for AI agents**: [Impeccable](https://github.com/pbakaus/impeccable), [Emil Kowalski's](https://github.com/emilkowalski/skills) motion and touch set, and [Svelte's own](https://github.com/sveltejs/ai-tools), in the repo so every agent has the same ones. Text only: nothing in them runs. `AGENTS.md` says when to use each.
- **Delivery**: GitHub Actions tests every push, puts every branch online, builds its installers, deploys `master`, and drafts releases.

Each generated app's README covers its own commands and first deploy.

## Working on the template

| Path | What it is |
| --- | --- |
| `src/`, `index.html`, `public/` | The app itself. Theme tokens are in `src/styles/theme.css` |
| `AGENTS.md` | Rules for AI agents. `start.js` rewrites the `<!-- setup:* -->` blocks; `git:mode` rewrites the `<!-- git-mode -->` block |
| `.agents/`, `.claude/` | The design skills: shared ones, and Claude's copy. `addons/setup/skills.js` lists and updates them |
| `start.js`, `addons/setup/` | Setup: questions, files, Git and GitHub. `start.cmd`, `start.bat`, `start.ps1` and `start.sh` only launch it |
| `addons/accounts/` | Clerk, the Worker, D1. `native/` is added when the app also has native targets |
| `addons/desktop/` | The Tauri shell and the workflow that builds previews and releases |
| `.github/workflows/weekly-update.yml` | Every Monday, moves every dependency and skill to its newest version and keeps it if everything still builds. It tries again twice that day before it opens an issue. `addons/setup/update.js` does the updating; run it by hand any time |
| `.github/workflows/check-template.yml` | Generates apps from every branch of this template and builds them on every platform. Also puts the demo app on the Releases page, for `master` and for each branch |
| `scripts/`, `wrangler.jsonc`, `.github/workflows/deploy.yml` | The Git mode switch, and Cloudflare deploys, previews and environments. This repo and every app share them |
