# __APP_TITLE__

__APP_DESCRIPTION__

Built by DOGS with Vite, Svelte 5, Tailwind CSS v4 and plain JavaScript.

```
npm install
npm run dev
```

## Template updates

This app came from the DOGS template, which moves to the newest packages every week. Nothing changes here until you say so: `npm run dev` mentions it when the template has something new, and this brings it in, keeping the app's own changes:

```
npm run template -- update
```

`template.json` remembers which version of the template the app is on. Don't edit or delete it.

## Git modes

How AI agents use Git in this repo. Every agent commits under its own name, and `master` is the only root branch (there is no `main`). `npm run git:mode` shows the mode; `npm run git:mode -- <mode>` switches at any point:

1. **Greenfield** (`greenfield`): no customers or money yet. Agents use a branch per task, then push straight to `master`. A change over 1000 lines opens a pull request instead.
2. **PR Mode** (`pr`): customers and money are involved. Every change goes through a pull request the owner approves. Switching also locks `master` on GitHub, which needs the GitHub CLI signed in as a repository admin. On GitHub's free plan only public repositories can be locked.

## Browser support

- **The app** runs on Chrome/Edge 99+, Firefox 97+ and Safari 15.4+ (`vite.config.js`).
- **Static fallback**: older browsers (down to Chrome 40) and visitors with JS off get the plain page in `index.html`.
