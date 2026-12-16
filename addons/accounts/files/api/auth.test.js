// `npm test`. Every way a token can be wrong must leave the caller signed out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SignJWT, generateKeyPair } from 'jose';
import { authenticate } from './auth.js';

const ISSUER = 'https://example.clerk.accounts.dev';
const PUBLISHABLE_KEY = `pk_test_${btoa('example.clerk.accounts.dev$')}`;
const ORIGIN = 'https://app.example';
const CLAIMS = { sub: 'user_1', sid: 'sess_1', azp: ORIGIN };
const { publicKey, privateKey } = await generateKeyPair('RS256');
const { privateKey: otherKey } = await generateKeyPair('RS256');

/** Signs a token like Clerk's, with the given differences. */
function sign({ claims = {}, issuer = ISSUER, expires = '1m', key = privateKey } = {}) {
  return new SignJWT({ ...CLAIMS, ...claims }).setProtectedHeader({ alg: 'RS256' }).setIssuer(issuer).setIssuedAt().setExpirationTime(expires).sign(key);
}

function check(authorization) {
  const request = new Request(`${ORIGIN}/api/me`, { headers: authorization ? { Authorization: authorization } : {} });
  return authenticate(request, PUBLISHABLE_KEY, (origin) => origin === ORIGIN, publicKey);
}

test('accepts a valid token', async () => {
  assert.deepEqual(await check(`Bearer ${await sign()}`), { userId: 'user_1', sessionId: 'sess_1' });
});

const REJECTED = {
  'no token': async () => '',
  'not a token': async () => 'Bearer nonsense',
  'wrong scheme': async () => `Basic ${await sign()}`,
  'another signing key': async () => `Bearer ${await sign({ key: otherKey })}`,
  'another Clerk app': async () => `Bearer ${await sign({ issuer: 'https://other.clerk.accounts.dev' })}`,
  expired: async () => `Bearer ${await sign({ expires: '-1m' })}`,
  'another site': async () => `Bearer ${await sign({ claims: { azp: 'https://evil.example' } })}`,
  'unfinished sign-up': async () => `Bearer ${await sign({ claims: { sts: 'pending' } })}`,
  'no user': async () => `Bearer ${await sign({ claims: { sub: undefined } })}`,
  unsigned: async () => `Bearer ${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ ...CLAIMS, iss: ISSUER, exp: 9999999999 }))}.`,
};
for (const [name, authorization] of Object.entries(REJECTED)) {
  test(`rejects: ${name}`, async () => assert.equal(await check(await authorization()), null));
}
