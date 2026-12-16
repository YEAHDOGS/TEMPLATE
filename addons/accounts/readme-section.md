## How it fits together

- `src/`: the Svelte app. `src/lib/session.svelte.js` holds who is signed in; `src/lib/api.js` calls the API as that user.
- `api/`: the Cloudflare Worker that serves the app and `/api/*`, configured in `wrangler.jsonc`. Add routes in `api/worker.js` and database changes with `npm run db:new <name>`.
- `environments.json`: the Clerk key and API address for development (laptops, previews and dev), staging and production. All of it is public; secrets never go here.

`npm run dev` runs the local database, the API and the app together. `npm test` checks that bad sign-in tokens are refused.

## Accounts (Clerk)

```js
import { session } from './lib/session.svelte.js';
session.user; // { id, name, email, imageUrl } or null; reactive, and on screen instantly for returning users
session.status; // 'loading' | 'signed-in' | 'signed-out' | 'offline'
await session.signIn(); // also openProfile() and signOut()

import { api } from './lib/api.js';
const me = await (await api('/api/me')).json();
```

If setup made a development Clerk app, its claim link is in `clerk.local`. Open it to put the app in your Clerk account.

**Going live:** create the production instance at dashboard.clerk.com, then `npm run clerk -- key <pk_live_...>`.

**One account across DOGS apps:** give every app the same Clerk app. On the web, apps on subdomains of the Clerk app's domain also share the sign-in itself: signing in to one signs you in to all. Native apps share the account but sign in once per device.
