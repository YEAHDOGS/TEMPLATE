// Calls this app's own API, signed in or not, from the web and native apps alike.
import { API_URL, IS_NATIVE } from './environment.js';
import { session } from './session.svelte.js';

const STATUS_UNAUTHORIZED = 401;
const MISSING_API_URL = 'Set production.apiUrl in environments.json to the deployed Worker: native apps have no API of their own.';

/**
 * `fetch` for `/api/*` paths, with the user's token attached. A rejected token is renewed and retried once.
 * @param {string} path Starts with `/api/`.
 * @param {RequestInit} [options]
 * @returns {Promise<Response>}
 */
export async function api(path, options = {}) {
  if (IS_NATIVE && !import.meta.env.DEV && !API_URL) throw new Error(MISSING_API_URL);
  const send = async (skipCache) => {
    const headers = new Headers(options.headers);
    const token = session.user ? await session.getToken({ skipCache }) : null;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(API_URL + path, { ...options, headers });
  };
  const response = await send(false);
  return response.status === STATUS_UNAUTHORIZED && session.user ? send(true) : response;
}
