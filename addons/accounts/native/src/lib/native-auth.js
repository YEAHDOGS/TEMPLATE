// Clerk inside the Tauri shell. Loaded by session.svelte.js in native apps only.
// Native webviews can't keep Clerk's cookies, so the session token is stored here and sent as a header. Google and
// other providers refuse to sign in inside a webview, so they open in the system browser and come back through the
// app's own link scheme (its identifier, e.g. net.dogs.myapp://). Same approach as Clerk's official Electron SDK.
import { getIdentifier } from '@tauri-apps/api/app';
import { onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';

const TOKEN_STORAGE_KEY = 'session:native-token';
const CALLBACK_HOST = 'auth';
// Marks each attempt, so a late answer from an abandoned sign-in is ignored.
const ATTEMPT_PARAM = 'attempt';
const CALLBACK_TIMEOUT_MS = 180_000;
const BEARER_PREFIX = /^Bearer /;

/** True when this device has signed in before. */
export function hasToken() {
  return Boolean(localStorage.getItem(TOKEN_STORAGE_KEY));
}

/**
 * Connects a Clerk instance to this device's token store and system browser.
 * @param {any} clerk The instance, before `load()`.
 * @returns {Promise<object>} Extra options for `clerk.load()`.
 */
export async function connect(clerk) {
  clerk.__internal_onBeforeRequest(async (request) => {
    request.credentials = 'omit';
    request.url?.searchParams.append('_is_native', '1');
    const headers = new Headers(request.headers);
    headers.set('Authorization', `Bearer ${localStorage.getItem(TOKEN_STORAGE_KEY) ?? ''}`);
    request.headers = headers;
  });
  clerk.__internal_onAfterResponse(async (_request, response) => {
    const token = response?.headers.get('Authorization')?.replace(BEARER_PREFIX, '');
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
  });

  const scheme = await getIdentifier();
  let attempt = '';
  /** @type {{ finish: (url: string) => void, cancel: (reason: string) => void } | null} */
  let pending = null;
  await onOpenUrl((urls) => {
    const callback = urls.find((url) => url.startsWith(`${scheme}://${CALLBACK_HOST}`) && new URL(url).searchParams.get(ATTEMPT_PARAM) === attempt);
    if (callback) pending?.finish(callback);
  });

  return {
    standardBrowser: false,
    allowedRedirectProtocols: [`${scheme}:`, location.protocol],
    __internal_oauthTransport: {
      getRedirectUrl: async () => {
        attempt = crypto.randomUUID();
        return `${scheme}://${CALLBACK_HOST}/?${ATTEMPT_PARAM}=${attempt}`;
      },
      open: (url) => {
        pending?.cancel('Another sign-in was started.');
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => pending?.cancel('Sign-in timed out.'), CALLBACK_TIMEOUT_MS);
          pending = {
            finish: (callbackUrl) => { clearTimeout(timer); pending = null; resolve({ callbackUrl }); },
            cancel: (reason) => { clearTimeout(timer); pending = null; reject(new Error(reason)); },
          };
          openUrl(url.href).catch((error) => pending?.cancel(String(error)));
        });
      },
    },
  };
}
