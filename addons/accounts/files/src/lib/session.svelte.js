// The one source of truth for who is signed in, on every platform. Import `session` anywhere; never call Clerk directly.
//   session.user      who is signed in ({ id, name, email, imageUrl }) or null
//   session.status    'loading' | 'signed-in' | 'signed-out' | 'offline'
//   session.signIn()  session.openProfile()  session.signOut()
//
// The last user is remembered on the device, so a returning user's name is on screen at first paint and stays there
// offline. It is display data only: the API checks a signed token on every request (api/auth.js).
import { ENVIRONMENT, IS_NATIVE } from './environment.js';

// Clerk serves its own scripts from each app's Clerk domain and ships security fixes within the major version.
const CLERK_CORE_PATH = 'npm/@clerk/clerk-js@6/dist/clerk.browser.js';
const CLERK_UI_PATH = 'npm/@clerk/ui@1/dist/ui.browser.js';
const USER_STORAGE_KEY = 'session:user';
// Clerk sets this cookie to the sign-in time for the whole root domain, and to 0 when signed out.
const SIGNED_IN_COOKIE = /(?:^|; )__client_uat(?:_[\w-]+)?=[1-9]/;
// Clerk adds these to the URL when it returns from a provider such as Google.
const CLERK_RETURN_PARAM = '__clerk';
const CLERK_VIRTUAL_ROUTE = 'CLERK-ROUTER';
const MISSING_KEY = 'No Clerk publishable key for this environment. Run `npm run clerk -- key <pk_...>`.';
// Clerk's own names for the theme tokens in src/styles/theme.css.
const CLERK_THEME = {
  colorPrimary: '--color-neon-red',
  colorBackground: '--color-card',
  colorInput: '--color-app',
  colorForeground: '--color-white',
  colorMutedForeground: '--color-muted',
  colorInputForeground: '--color-white',
  colorNeutral: '--color-white',
};
// Only exists in apps with native targets; the glob is empty in web-only apps.
const NATIVE_AUTH = import.meta.glob('./native-auth.js');

/** @typedef {{ id: string, name: string, email: string, imageUrl: string }} SessionUser */

/** Storage throws in private windows and when site data is blocked; the session then lives in memory only. */
function storage(method, ...args) {
  try {
    return localStorage[method](...args);
  } catch {
    return null;
  }
}

/** @returns {SessionUser | null} */
function rememberedUser() {
  try {
    return JSON.parse(storage('getItem', USER_STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

/** Loads one of Clerk's scripts from the app's own Clerk domain. */
function loadScript(path) {
  const key = ENVIRONMENT.clerkPublishableKey;
  const clerkDomain = atob(key.split('_')[2]).replace(/\$$/, '');
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://${clerkDomain}/${path}`;
    script.crossOrigin = 'anonymous';
    script.dataset.clerkPublishableKey = key;
    script.onload = () => resolve(undefined);
    script.onerror = () => {
      script.remove();
      reject(new Error(`Could not load ${path}`));
    };
    document.head.append(script);
  });
}

/** Keeps Clerk from reloading the page after sign-in: same-app moves only update the address. */
function navigate(to, metadata) {
  if (to.includes(CLERK_VIRTUAL_ROUTE)) return;
  const url = new URL(to, location.href);
  if (url.protocol === location.protocol && url.host === location.host) history.replaceState(history.state, '', url);
  else metadata?.windowNavigate(to);
}

class Session {
  /** @type {'loading' | 'signed-in' | 'signed-out' | 'offline'} */
  status = $state('loading');
  /** @type {SessionUser | null} */
  user = $state.raw(rememberedUser());
  #clerk = null;
  #starting = null;
  #ui = null;
  #showUi = null;

  /** Call once at launch. Visitors who were never signed in download nothing from Clerk until they press Sign in. */
  async restore() {
    addEventListener('online', () => this.status === 'offline' && this.#start().catch(() => {}));
    // Signing in on another tab signs this one in too. Clerk itself spreads sign-outs.
    addEventListener('storage', (event) => event.key === USER_STORAGE_KEY && event.newValue && this.#start().catch(() => {}));
    const native = await NATIVE_AUTH['./native-auth.js']?.();
    const mayBeSignedIn = this.user || (IS_NATIVE ? native?.hasToken() : SIGNED_IN_COOKIE.test(document.cookie)) || location.href.includes(CLERK_RETURN_PARAM);
    if (!mayBeSignedIn) {
      this.status = 'signed-out';
      return;
    }
    await this.#start().catch(() => {});
  }

  async signIn() {
    await this.#start();
    await this.#loadUi();
    if (!this.#clerk.user) this.#clerk.openSignIn({});
  }

  async openProfile() {
    await this.#start();
    await this.#loadUi();
    this.#clerk.openUserProfile({});
  }

  async signOut() {
    await this.#start();
    await this.#clerk.signOut();
  }

  /**
   * A short-lived token that proves who the user is. `api()` in api.js adds it for you.
   * @param {{ skipCache?: boolean }} [options]
   * @returns {Promise<string | null>}
   */
  async getToken(options) {
    await this.#start();
    return (await this.#clerk.session?.getToken(options)) ?? null;
  }

  /** Loads Clerk once. A failed load (no network) keeps the remembered user and can be tried again. */
  #start() {
    this.#starting ??= this.#load().catch((error) => {
      this.#starting = null;
      this.status = 'offline';
      throw error;
    });
    return this.#starting;
  }

  async #load() {
    if (!ENVIRONMENT.clerkPublishableKey) {
      console.error(MISSING_KEY);
      throw new Error(MISSING_KEY);
    }
    if (!window.Clerk) await loadScript(CLERK_CORE_PATH);
    const clerk = window.Clerk;
    const native = IS_NATIVE ? await NATIVE_AUTH['./native-auth.js']() : null;
    const style = getComputedStyle(document.documentElement);
    const variables = Object.fromEntries(Object.entries(CLERK_THEME).map(([name, token]) => [name, style.getPropertyValue(token)]));
    await clerk.load({
      routerPush: navigate,
      routerReplace: navigate,
      appearance: { variables },
      // Clerk's sign-in screens are a second download; hand them over only when one is opened (#loadUi).
      ui: { ClerkUI: new Promise((resolve) => { this.#showUi = resolve; }) },
      ...(await native?.connect(clerk)),
    });
    this.#clerk = clerk;
    clerk.addListener(({ user }) => this.#update(user));
  }

  #loadUi() {
    this.#ui ??= loadScript(CLERK_UI_PATH).then(
      () => this.#showUi(window.__internal_ClerkUICtor),
      (error) => {
        this.#ui = null;
        throw error;
      },
    );
    return this.#ui;
  }

  /** Follows Clerk: runs on sign-in, sign-out, expiry and profile edits. `undefined` means a change is in progress. */
  #update(clerkUser) {
    if (clerkUser === undefined) return;
    const email = clerkUser?.primaryEmailAddress?.emailAddress ?? '';
    this.user = clerkUser && { id: clerkUser.id, name: clerkUser.fullName || clerkUser.username || email, email, imageUrl: clerkUser.imageUrl };
    this.status = clerkUser ? 'signed-in' : 'signed-out';
    if (clerkUser) storage('setItem', USER_STORAGE_KEY, JSON.stringify(this.user));
    else storage('removeItem', USER_STORAGE_KEY);
  }
}

export const session = new Session();
