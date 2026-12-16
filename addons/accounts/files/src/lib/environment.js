// Where this build runs and which Clerk app and API it talks to. Values come from environments.json, which the Worker
// reads too, so a key or URL is only ever written once. Everything in that file is public: never put a secret there.
import ENVIRONMENTS from '../../environments.json';

// True inside the Tauri shell. Tauri sets the global itself, so web builds need no Tauri package to ask.
export const IS_NATIVE = Boolean(/** @type {any} */ (globalThis).isTauri);

// Vite's mode names match the keys. Laptops, branch previews and the dev address are all `development`.
export const ENVIRONMENT = ENVIRONMENTS[/** @type {keyof typeof ENVIRONMENTS} */ (import.meta.env.MODE)];

// The web app and its API share an origin. A packaged native app has no server of its own, so it calls the deployed one;
// a branch's preview build is given that branch's own API.
export const API_URL = IS_NATIVE && !import.meta.env.DEV ? import.meta.env.VITE_API_URL || ENVIRONMENT.apiUrl : '';
