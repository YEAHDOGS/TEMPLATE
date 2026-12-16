import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'

/** @type {import("@sveltejs/vite-plugin-svelte").SvelteConfig} */
export default {
  preprocess: vitePreprocess(),
  // Zero warnings: a compiler warning fails the build instead of scrolling past.
  onwarn(warning, handler) {
    if (process.env.NODE_ENV === 'production') throw new Error(`${warning.filename}: ${warning.message}`)
    handler(warning)
  },
}
