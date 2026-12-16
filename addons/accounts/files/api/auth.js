// Checks who is calling. Clerk signs every session token; this verifies the signature against the Clerk app's public
// keys, which it keeps for a while, so the API needs no secret and makes no request to Clerk per call.
// The signature check itself is the platform's own Web Crypto, so there is no package to trust or update.

const BEARER_TOKEN = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/;
// Clerk signs with RS256. Accepting only that is what stops a token from choosing a weaker check, or none.
const ALGORITHM = 'RS256';
const WEB_CRYPTO_ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const CLOCK_TOLERANCE_S = 5;
const SESSION_PENDING = 'pending';
const KEYS_PATH = '/.well-known/jwks.json';
const KEYS_TIMEOUT_MS = 5_000;
const KEYS_MAX_AGE_MS = 10 * 60_000;
// A token signed with an unknown key may mean Clerk has new keys. Looking again has to wait this long, so made-up
// tokens can't turn into a flood of requests to Clerk.
const KEYS_MIN_AGE_MS = 30_000;
/** @type {Map<string, { keys: Map<string, CryptoKey>, fetchedAt: number }>} */
const keysByIssuer = new Map();

/**
 * The Clerk domain inside a publishable key, which is also what Clerk signs its tokens as.
 * @param {string} publishableKey
 */
export function clerkIssuer(publishableKey) {
  return `https://${atob(publishableKey.split('_')[2]).replace(/\$$/, '')}`;
}

/** The bytes in one base64url part of a token, or null when it is malformed. @param {string} part */
function decode(part) {
  try {
    return Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The JSON object in one part of a token, or null when there is none. @param {string} part */
function decodeObject(part) {
  try {
    const value = JSON.parse(new TextDecoder().decode(decode(part) ?? undefined));
    return typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Clerk's public key with this ID, from memory or from Clerk. Throws when Clerk can't be reached.
 * @param {string} issuer
 * @param {string} keyId
 * @returns {Promise<CryptoKey | undefined>}
 */
async function findKey(issuer, keyId) {
  const cached = keysByIssuer.get(issuer);
  const known = cached?.keys.get(keyId);
  const age = Date.now() - (cached?.fetchedAt ?? 0);
  if (cached && age < (known ? KEYS_MAX_AGE_MS : KEYS_MIN_AGE_MS)) return known;
  const response = await fetch(issuer + KEYS_PATH, { signal: AbortSignal.timeout(KEYS_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Clerk's public keys are unavailable (${response.status}).`);
  const { keys: published } = /** @type {any} */ (await response.json());
  const keys = new Map();
  for (const key of published.filter(({ alg }) => alg === ALGORITHM)) {
    keys.set(key.kid, await crypto.subtle.importKey('jwk', key, WEB_CRYPTO_ALGORITHM, false, ['verify']));
  }
  keysByIssuer.set(issuer, { keys, fetchedAt: Date.now() });
  return keys.get(keyId);
}

/**
 * Returns the signed-in user, or null when there is no valid token. Only the Authorization header counts, never a
 * cookie, so another site can't make a signed-in browser act here.
 * @param {Request} request
 * @param {string} publishableKey
 * @param {(origin: string) => boolean} isAllowedOrigin Whether tokens made for this origin count.
 * @returns {Promise<{ userId: string, sessionId: string } | null>}
 */
export async function authenticate(request, publishableKey, isAllowedOrigin) {
  const [, header, payload, signature] = request.headers.get('Authorization')?.match(BEARER_TOKEN) ?? [];
  const about = header && decodeObject(header);
  // `crit` lists extensions that must be understood. Clerk uses none, so there are none to accept.
  if (!about || about.alg !== ALGORITHM || about.crit) return null;

  const issuer = clerkIssuer(publishableKey);
  const key = await findKey(issuer, about.kid);
  if (!key) return null;
  const signed = new TextEncoder().encode(`${header}.${payload}`);
  const signatureBytes = decode(signature);
  if (!signatureBytes || !(await crypto.subtle.verify(WEB_CRYPTO_ALGORITHM, key, signatureBytes, signed))) return null;

  // From here on the claims are Clerk's own words. They still have to be for this app, this site and this moment.
  const claims = decodeObject(payload);
  const now = Date.now() / 1000;
  if (claims?.iss !== issuer) return null;
  if (typeof claims.exp !== 'number' || now >= claims.exp + CLOCK_TOLERANCE_S) return null;
  if (claims.nbf !== undefined && !(claims.nbf <= now + CLOCK_TOLERANCE_S)) return null;
  if (claims.azp && !isAllowedOrigin(claims.azp)) return null;
  if (claims.sts === SESSION_PENDING) return null;
  if (typeof claims.sub !== 'string' || typeof claims.sid !== 'string' || !claims.sub || !claims.sid) return null;
  return { userId: claims.sub, sessionId: claims.sid };
}
