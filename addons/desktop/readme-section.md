## Native apps (Tauri 2)

Selected targets: __PLATFORMS__.

- `npm run tauri:dev` opens the desktop app in development; `npm run tauri:build` builds an installer for this computer.
- `npm run tauri -- android init` once, then `npm run tauri -- android dev`. The same for `ios` on a Mac.
- `npm run tauri:icon` remakes every app icon from `public/favicon.svg`.
- **Taskbar icon** (the menu bar on a Mac): clicking it opens a small pop-up, `src/Tray.svelte`, and closing the window leaves the app running. One line under `app` in `src/tauri/tauri.conf.json` turns it on; delete the line to turn it off:
  ```json
  "trayIcon": { "id": "main", "iconPath": "icons/32x32.png", "tooltip": "__APP_TITLE__", "showMenuOnLeftClick": false },
  ```
- **Previews**: every push to a branch builds each target and links the downloads on the commit. Private repositories pay for these minutes, and Mac and iPhone builds cost ten times as much: set the repository variable `PREVIEW_PLATFORMS` (for example `windows android`) to build fewer.
- **Releases**: raise the version in `package.json`, then **Actions > Build apps > Run workflow** makes a draft release with the installers. The optional signing secrets are listed at the top of `.github/workflows/build-apps.yml`.
- **iPhone**: installing on a real iPhone needs a paid Apple developer account and its signing secrets. Until then, try the web preview on the phone.
