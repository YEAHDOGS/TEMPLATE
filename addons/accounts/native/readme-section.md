### Signing in on desktop and mobile

Email sign-in happens in the app. Google and other providers open in the system browser and return through the app's own link scheme, `__APP_ID__://`. The Clerk app must allow this once, from any machine with its secret key:

```
CLERK_SECRET_KEY=sk_... npm run clerk -- native
```

In PowerShell, set `$env:CLERK_SECRET_KEY` first. Setup already did this if it made the Clerk app. The same step is needed again for the production Clerk instance. On macOS, returning from the browser only works in a built app, not in `npm run tauri:dev`.
