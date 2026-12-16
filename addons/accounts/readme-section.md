## How it fits together

- `src/`: the Svelte app. `src/lib/session.svelte.js` holds who is signed in; `src/lib/api.js` calls the API as that user.
- `api/`: the Cloudflare Worker that serves the app and `/api/*`. Add routes in `api/worker.js` and database changes with `npm run db:new <name>`.
- `environments.json`: the Clerk key and API address for development, staging and production. All of it is public; secrets never go here.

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

## Deploying

| Environment | Where | Database |
| --- | --- | --- |
| Development | `npm run dev` | a file in `api/.wrangler/`, never committed |
| Staging | a preview address per branch | `__APP_CFNAME__-staging`, test data only, shared by all previews |
| Production | `master` | `__APP_CFNAME__-production` |

Once, before the first deploy:

1. `npx wrangler login`, then `npm run cloud:setup`. It creates both Workers and both databases and prints their addresses.
2. Put the production address in `environments.json` under `production.apiUrl`. Native apps call it.
3. Add the GitHub secrets `CLOUDFLARE_API_TOKEN` (Workers and D1 edit access) and `CLOUDFLARE_ACCOUNT_ID`. Secrets set on the GitHub organization cover every public repository at once.

After that, GitHub Actions tests, migrates and deploys every push.
