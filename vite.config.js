import { existsSync } from 'node:fs'
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { templateNews } from './scripts/template.js'

// Oldest browsers that get the full app: the first releases with CSS cascade layers, which Tailwind v4 requires.
// Anything older (down to the Chrome 40 Potato Target) gets the static fallback page in index.html instead.
// CSS is lowered by Lightning CSS (oklch -> rgb, color-mix fallbacks, etc.), which costs nothing at runtime.
const APP_CSS_TARGET = ['chrome99', 'edge99', 'firefox97', 'safari15.4', 'ios15.4']
// JS is lowered by Oxc. Safari stays at 16.4: anything lower makes Oxc rewrite every private class field in
// Svelte's runtime into WeakMap helpers for ALL browsers. Safari 15.4-16.3 can still run it natively, and the
// index.html error net swaps in the fallback page if one of them can't.
const APP_JS_TARGET = ['chrome99', 'edge99', 'firefox97', 'safari16.4', 'ios16.4']
// The optional Tauri shell lives in src/tauri; its Rust build output must not trigger dev reloads.
const NATIVE_SHELL_GLOB = '**/src/tauri/**'
// `npm run dev` in an app with an API starts it first and says where it is (scripts/dev.js).
const API_PROXY = process.env.API_PORT ? { '/api': `http://127.0.0.1:${process.env.API_PORT}` } : undefined
// The desktop app opens this exact port, so it must not move. In a browser any free port works.
const IS_FOR_TAURI = Boolean(process.env.TAURI_ENV_PLATFORM)
// The desktop app's taskbar pop-up is a page of its own. Websites and phone apps don't get it.
const DESKTOP_PLATFORMS = ['windows', 'darwin', 'linux']
const POPUP_PAGE = 'tray.html'
const HAS_POPUP = DESKTOP_PLATFORMS.includes(process.env.TAURI_ENV_PLATFORM) && existsSync(POPUP_PAGE)
// Says in the terminal, once the app is running, when the DOGS template has something new. Never part of a build.
/** @type {import('vite').Plugin} */
const TEMPLATE_NEWS = {
  name: 'template-news',
  apply: 'serve',
  configureServer({ httpServer, config }) {
    httpServer?.once('listening', async () => {
      const news = await templateNews()
      if (news) config.logger.info(`\n${news}`)
    })
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    svelte(),
    TEMPLATE_NEWS
  ],
  server: {
    strictPort: IS_FOR_TAURI,
    proxy: API_PROXY,
    watch: { ignored: [NATIVE_SHELL_GLOB] },
  },
  build: {
    target: APP_JS_TARGET,
    cssTarget: APP_CSS_TARGET,
    rolldownOptions: { input: HAS_POPUP ? ['index.html', POPUP_PAGE] : 'index.html' },
  },
})
