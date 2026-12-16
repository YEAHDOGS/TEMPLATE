## Deploying

A static site on Cloudflare Pages: local and production, no staging. Every branch is built by GitHub Actions; only `master` is deployed.

Once, before the first deploy:

1. `npm run cloud:setup` creates the Pages project.
2. Add the GitHub secrets `CLOUDFLARE_API_TOKEN` (Pages edit access) and `CLOUDFLARE_ACCOUNT_ID`. Secrets set on the GitHub organization cover every public repository at once.
