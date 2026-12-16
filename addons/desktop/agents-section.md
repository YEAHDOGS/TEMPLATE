## Native apps (Tauri 2)
- Selected native targets: __PLATFORMS__.
- `src/tauri/` is the Rust shell; the Svelte web app is the product and must keep building on its own.
- Detect the shell with `globalThis.isTauri`, and keep every feature working in a plain browser. Load Tauri packages with a dynamic import so web visitors never download them.
- The window's content security policy is in `src/tauri/tauri.conf.json`. Keep `script-src` to the app itself and Clerk: the native session token is in webview storage, so a foreign script could read it.
- `src/tauri/capabilities/default.json` lists what the window may ask the device for. Add a permission only when a feature needs it.
- The app identifier is also its link scheme and its Clerk callback. Never change it after release.
- `.github/workflows/build-apps.yml` builds every target, each on its own runner: a preview for each branch push, and a draft release when run by hand. Both use `.github/actions/build-app`. Keep each target buildable without the others.
- Previews install as a separate app: `scripts/mark-preview.js` adds `.preview` to the identifier. `src/tauri/preview.keystore` is a public test key on purpose; never sign a release with it.
- Check native window layouts down to 320×320; every responsive layout requirement applies.
