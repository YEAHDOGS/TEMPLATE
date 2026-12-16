// Points this app at a Clerk app. Setup uses it; run it again when the real Clerk app exists.
//   npm run clerk -- key <pk_test_...>               development, previews and staging (and production until it has its own)
//   npm run clerk -- key <pk_live_...>               production
//   npm run clerk -- native                          lets the native apps sign in; reads CLERK_SECRET_KEY
// The secret key is used from this machine only and is never saved in the repo.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const ENVIRONMENTS_PATH = join(ROOT, 'environments.json');
const TAURI_CONFIG_PATH = join(ROOT, 'src', 'tauri', 'tauri.conf.json');
// Written by setup for a Clerk app it created; ignored by Git (*.local).
const LOCAL_KEYS_PATH = join(ROOT, 'clerk.local');
const CLERK_API = 'https://api.clerk.com/v1';
const PUBLISHABLE_KEY = /^pk_(test|live)_[A-Za-z0-9+/=]+$/;
const LIVE_PREFIX = 'pk_live_';
const DEV_ORIGIN = 'http://localhost:5173';
const NATIVE_ORIGINS = ['tauri://localhost', 'http://tauri.localhost'];
const CAPTCHA_ORIGIN = 'https://challenges.cloudflare.com';
// Clerk's own bot protection, loaded by its sign-in screens.
const PROTECT_ORIGIN = 'https://*.protect.clerk.com';
const CALLBACK_PATH = '://auth/';
// The preview copy of the app has its own identifier (scripts/mark-preview.js). It only ever uses the development Clerk.
const PREVIEW_SUFFIX = '.preview';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** True for a well-formed publishable key. */
export function isPublishableKey(key) {
  return PUBLISHABLE_KEY.test(key);
}

/**
 * Saves a publishable key for the environments it belongs to, and lets the native shell load scripts from its Clerk
 * domain. A test key fills production too until a live one is set, so a new app works everywhere straight away.
 * @param {string} key
 */
export function setKey(key) {
  const environments = readJson(ENVIRONMENTS_PATH);
  const isLive = key.startsWith(LIVE_PREFIX);
  for (const [name, environment] of Object.entries(environments)) {
    const hasLiveKey = environment.clerkPublishableKey.startsWith(LIVE_PREFIX);
    if (isLive ? name === 'production' : !hasLiveKey) environment.clerkPublishableKey = key;
  }
  writeJson(ENVIRONMENTS_PATH, environments);
  if (!existsSync(TAURI_CONFIG_PATH)) return;
  const config = readJson(TAURI_CONFIG_PATH);
  const clerkOrigins = Object.values(environments).map((environment) => `https://${atob(environment.clerkPublishableKey.split('_')[2]).replace(/\$$/, '')}`);
  config.app.security.csp['script-src'] = ["'self'", ...new Set(clerkOrigins), PROTECT_ORIGIN, CAPTCHA_ORIGIN];
  config.app.security.csp['frame-src'] = [CAPTCHA_ORIGIN];
  writeJson(TAURI_CONFIG_PATH, config);
}

/** Calls Clerk's Backend API and returns the parsed answer, or throws with Clerk's own message. */
async function clerkApi(method, path, secretKey, body) {
  const response = await fetch(CLERK_API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(secretKey && { Authorization: `Bearer ${secretKey}` }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const answer = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(answer?.errors?.[0]?.long_message ?? `Clerk answered ${response.status}`);
  return answer;
}

/** Creates a development Clerk app that belongs to nobody until someone opens its claim link. */
export async function createDevApp() {
  const app = await clerkApi('POST', '/accountless_applications', '', {});
  const keys = { publishableKey: app.publishable_key, secretKey: app.secret_key, claimUrl: app.claim_url };
  writeJson(LOCAL_KEYS_PATH, keys);
  return keys;
}

/**
 * Allows this app's native builds to sign in. Keeps what other apps sharing the Clerk app already registered.
 * @param {string} secretKey
 */
export async function allowNative(secretKey) {
  const { identifier } = readJson(TAURI_CONFIG_PATH);
  const instance = await clerkApi('GET', '/instance', secretKey);
  const isDevelopment = instance.environment_type === 'development';
  const devOrigins = isDevelopment ? [DEV_ORIGIN] : [];
  const callbacks = [identifier, ...(isDevelopment ? [identifier + PREVIEW_SUFFIX] : [])].map((scheme) => scheme + CALLBACK_PATH);
  await clerkApi('PATCH', '/instance', secretKey, { allowed_origins: [...new Set([...(instance.allowed_origins ?? []), ...devOrigins, ...NATIVE_ORIGINS])] });
  const redirects = await clerkApi('GET', '/redirect_urls', secretKey);
  const known = (Array.isArray(redirects) ? redirects : redirects.data).map((redirect) => redirect.url);
  for (const url of callbacks.filter((callback) => !known.includes(callback))) await clerkApi('POST', '/redirect_urls', secretKey, { url });
}

async function main([command, key]) {
  if (command === 'key' && isPublishableKey(key ?? '')) {
    setKey(key);
    console.log('Saved in environments.json. With native apps, run `npm run clerk -- native` next.');
    return;
  }
  if (command === 'native' && existsSync(TAURI_CONFIG_PATH)) {
    const secretKey = process.env.CLERK_SECRET_KEY || (existsSync(LOCAL_KEYS_PATH) ? readJson(LOCAL_KEYS_PATH).secretKey : '');
    if (!secretKey) throw new Error('Set CLERK_SECRET_KEY for this one command. It is on the API keys page at dashboard.clerk.com.');
    await allowNative(secretKey);
    console.log('Clerk now accepts this app on desktop and mobile.');
    return;
  }
  throw new Error('Use `npm run clerk -- key <pk_...>`, or `npm run clerk -- native` in an app with native targets.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
