// The app's API. Cloudflare serves the built app itself; only /api/* requests reach this code (see wrangler.jsonc).
// Add a route to ROUTES. Every route needs a signed-in user unless it says `open: true`.
import ENVIRONMENTS from '../environments.json';
import { authenticate } from './auth.js';

// Where the Tauri app runs from: macOS, iOS and Linux use the first, Windows and Android the second.
const NATIVE_ORIGINS = ['tauri://localhost', 'http://tauri.localhost'];
// Development also accepts the app from this computer, on whichever port was free.
const DEVELOPMENT = 'development';
const LOCAL_ORIGIN = /^http:\/\/localhost(:\d+)?$/;
const CORS_MAX_AGE_S = 86_400;

/** @typedef {{ request: Request, env: any, user: { userId: string, sessionId: string } | null }} RouteContext */

/** @type {Record<string, { open?: boolean, handle: (context: RouteContext) => Promise<Response> }>} */
const ROUTES = {
  'GET /api/health': {
    open: true,
    handle: async ({ env }) => Response.json({ ok: (await env.DB.prepare('SELECT 1 AS ready').first())?.ready === 1 }),
  },
  'GET /api/me': {
    handle: async ({ user }) => Response.json({ userId: user?.userId }),
  },
};

const fail = (status, error) => Response.json({ error }, { status });

/** Runs the matching route after the sign-in and rate limit checks. */
async function respond(request, env, isAllowedOrigin) {
  const route = ROUTES[`${request.method} ${new URL(request.url).pathname}`];
  if (!route) return fail(404, 'Not found');
  const { clerkPublishableKey } = ENVIRONMENTS[env.ENVIRONMENT];
  const user = route.open ? null : await authenticate(request, clerkPublishableKey, isAllowedOrigin);
  const caller = user?.userId ?? request.headers.get('CF-Connecting-IP') ?? 'local';
  if (!(await env.RATE_LIMITER.limit({ key: caller })).success) return fail(429, 'Too many requests');
  if (!route.open && !user) return fail(401, 'Sign in first');
  return route.handle({ request, env, user });
}

export default {
  /** @param {Request} request @param {any} env */
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const known = [new URL(request.url).origin, ...ENVIRONMENTS[env.ENVIRONMENT].origins, ...NATIVE_ORIGINS];
    const isAllowedOrigin = (from) => known.includes(from) || (env.ENVIRONMENT === DEVELOPMENT && LOCAL_ORIGIN.test(from));
    let response;
    if (request.method === 'OPTIONS') response = new Response(null, { status: 204 });
    else {
      response = await respond(request, env, isAllowedOrigin).catch((error) => {
        console.error(error);
        return fail(500, 'Something went wrong');
      });
    }
    const headers = new Headers(response.headers);
    headers.append('Vary', 'Origin');
    // Answers are private to the caller unless a route chose its own caching.
    if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
    if (origin && isAllowedOrigin(origin)) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      headers.set('Access-Control-Max-Age', String(CORS_MAX_AGE_S));
    }
    return new Response(response.body, { status: response.status, headers });
  },
};
