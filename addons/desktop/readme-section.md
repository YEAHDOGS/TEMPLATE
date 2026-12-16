## Native apps (Tauri 2)

Selected targets: __PLATFORMS__.

- `npm run tauri:dev` opens the desktop app in development; `npm run tauri:build` builds an installer for this computer.
- `npm run tauri -- android init` once, then `npm run tauri -- android dev`. The same for `ios` on a Mac.
- `npm run tauri:icon` remakes every app icon from `public/favicon.svg`.
- Installers for every target come from **Actions > Build apps > Run workflow**. The signing secrets it can use are listed at the top of `.github/workflows/build-apps.yml`.
