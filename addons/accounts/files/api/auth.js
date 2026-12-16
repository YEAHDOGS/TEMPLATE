// Checks who is calling. Clerk signs every session token; this verifies the signature against the Clerk app's public
// keys, so the API needs no secret and makes no request to Clerk per call (jose caches the keys).
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';

const BEARER_TOKEN = /^Bearer (\S+)$/;
const ALGORITHMS = ['RS256'];
const CLOCK_TOLERANCE_S = 5;
const SESSION_PENDING = 'pending';
/** @type {Map<string, ReturnType<typeof createRemoteJWKSet>>} */
const keysByIssuer = new Map();

/**
 * The Clerk domain inside a publishable key, which is also what Clerk signs its tokens as.
 * @param {string} publishableKey
 */
export function clerkIssuer(publishableKey) {
  return `https://${atob(publishableKey.split('_')[2]).replace(/\$$/, '')}`;
}

/**
 * Returns the signed-in user, or null when there is no valid token. Only the Authorization header counts, never a
 * cookie, so another site can't make a signed-in browser act here.
 * @param {Request} request
 * @param {string} publishableKey
 * @param {(origin: string) => boolean} isAllowedOrigin Whether tokens made for this origin count.
 * @param {Parameters<typeof jwtVerify>[1]} [keys] Public keys; fetched from Clerk unless given.
 * @returns {Promise<{ userId: string, sessionId: string } | null>}
 */
export async function authenticate(request, publishableKey, isAllowedOrigin, keys) {
  const token = request.headers.get('Authorization')?.match(BEARER_TOKEN)?.[1];
  if (!token) return null;
  const issuer = clerkIssuer(publishableKey);
  if (!keys && !keysByIssuer.has(issuer)) keysByIssuer.set(issuer, createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)));
  try {
    const { payload } = await jwtVerify(token, /** @type {any} */ (keys ?? keysByIssuer.get(issuer)), {
      issuer,
      algorithms: ALGORITHMS,
      clockTolerance: CLOCK_TOLERANCE_S,
      requiredClaims: ['sub', 'sid', 'exp'],
    });
    if (payload.azp && !isAllowedOrigin(String(payload.azp))) return null;
    if (payload.sts === SESSION_PENDING) return null;
    return { userId: String(payload.sub), sessionId: String(payload.sid) };
  } catch (error) {
    // A bad token means "not signed in". Failing to reach Clerk does not, so that is reported as an error instead.
    if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout)) return null;
    throw error;
  }
}
