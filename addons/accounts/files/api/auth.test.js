// `npm test`. Every way a token can be wrong must leave the caller signed out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authenticate } from './auth.js';

const ISSUER = 'https://example.clerk.accounts.dev';
const PUBLISHABLE_KEY = `pk_test_${btoa('example.clerk.accounts.dev$')}`;
const ORIGIN = 'https://app.example';
const KEY_ID = 'key_1';
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const EXPIRES_IN_S = 60;
const CLAIMS = { sub: 'user_1', sid: 'sess_1', azp: ORIGIN };
const { publicKey, privateKey } = await crypto.subtle.generateKey(RS256, true, ['sign', 'verify']);
const { privateKey: otherKey } = await crypto.subtle.generateKey(RS256, true, ['sign', 'verify']);
const encode = (data) => Buffer.from(data).toString('base64url');

// Stands in for Clerk's public keys, and counts how often they are asked for.
const publicKeys = { keys: [{ ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: KEY_ID }] };
let keyRequests = 0;
let isClerkUp = false;
globalThis.fetch = async (url) => {
  assert.equal(url, `${ISSUER}/.well-known/jwks.json`);
  keyRequests += 1;
  return isClerkUp ? Response.json(publicKeys) : new Response('', { status: 503 });
};

/** Signs a token like Clerk's, with the given differences. */
async function sign({ claims = {}, expiresIn = EXPIRES_IN_S, key = privateKey, keyId = KEY_ID, header: extra = {} } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: keyId, ...extra }));
  const payload = encode(JSON.stringify({ iss: ISSUER, iat: now, exp: now + expiresIn, ...CLAIMS, ...claims }));
  const signature = await crypto.subtle.sign(RS256.name, key, Buffer.from(`${header}.${payload}`));
  return `${header}.${payload}.${encode(signature)}`;
}

function check(authorization) {
  const request = new Request(`${ORIGIN}/api/me`, { headers: authorization ? { Authorization: authorization } : {} });
  return authenticate(request, PUBLISHABLE_KEY, (origin) => origin === ORIGIN);
}

test('reports an error, not a signed-out user, when Clerk is unreachable', async () => {
  await assert.rejects(check(`Bearer ${await sign()}`));
  isClerkUp = true;
});

test('accepts a valid token', async () => {
  assert.deepEqual(await check(`Bearer ${await sign()}`), { userId: 'user_1', sessionId: 'sess_1' });
});

const REJECTED = {
  'no token': async () => '',
  'not a token': async () => 'Bearer nonsense',
  'wrong scheme': async () => `Basic ${await sign()}`,
  'another signing key': async () => `Bearer ${await sign({ key: otherKey })}`,
  'another Clerk app': async () => `Bearer ${await sign({ claims: { iss: 'https://other.clerk.accounts.dev' } })}`,
  expired: async () => `Bearer ${await sign({ expiresIn: -EXPIRES_IN_S })}`,
  'another site': async () => `Bearer ${await sign({ claims: { azp: 'https://evil.example' } })}`,
  'unfinished sign-up': async () => `Bearer ${await sign({ claims: { sts: 'pending' } })}`,
  'unknown key ID': async () => `Bearer ${await sign({ keyId: 'key_2' })}`,
  'changed after signing': async () => `Bearer ${(await sign()).replace(/\.[^.]+\./, `.${encode(JSON.stringify({ ...CLAIMS, sub: 'user_2', iss: ISSUER, exp: 9999999999 }))}.`)}`,
  'not active yet': async () => `Bearer ${await sign({ claims: { nbf: Math.floor(Date.now() / 1000) + EXPIRES_IN_S } })}`,
  'never expires': async () => `Bearer ${await sign({ claims: { exp: undefined } })}`,
  'another algorithm': async () => `Bearer ${await sign({ header: { alg: 'HS256' } })}`,
  'unknown extension': async () => `Bearer ${await sign({ header: { crit: ['b64'] } })}`,
  'malformed signature': async () => `Bearer ${(await sign()).replace(/[^.]+$/, 'a')}`,
  'empty signature': async () => `Bearer ${(await sign()).replace(/[^.]+$/, '')}`,
  'no session': async () => `Bearer ${await sign({ claims: { sid: undefined } })}`,
  'no user': async () => `Bearer ${await sign({ claims: { sub: undefined } })}`,
  unsigned: async () => `Bearer ${encode(JSON.stringify({ alg: 'none', kid: KEY_ID }))}.${encode(JSON.stringify({ ...CLAIMS, iss: ISSUER, exp: 9999999999 }))}.`,
};
for (const [name, authorization] of Object.entries(REJECTED)) {
  test(`rejects: ${name}`, async () => assert.equal(await check(await authorization()), null));
}

test('asks Clerk for its keys once, however many tokens arrive', () => assert.equal(keyRequests, 2));
