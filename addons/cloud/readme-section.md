## Try every change

Every push to a branch is tested, built and put online by itself. Open the commit or pull request on GitHub and use the links next to its checks:

- **Open the preview**: the web app at its own address, which stays the same for the branch. This is also how to try it on an iPhone.
- **Get the apps** (apps with native targets): downloads for each platform, connected to that preview. They install as "__APP_TITLE__ Preview", next to the real app.

No GitHub needed: `npm run cloud -- preview` puts the current branch online from your computer. Deleting a branch deletes its preview.

## Environments

| Environment | When it updates | Data |
| --- | --- | --- |
| Local | `npm run dev` | on your computer |
| Previews, always on | every push to a branch | test data, shared with dev |
| `dev`, optional | every push to a branch; one fixed address | test data |
| `staging`, optional | every push to `master` | its own |
| `production`, always on | every push to `master`. With staging on, run **Actions > Deploy > Run workflow** to release | real |

`npm run cloud` shows what is on. `npm run cloud -- enable staging` (or `dev`) and `disable` change it at any time; commit `package.json` afterwards. Addresses are `<branch>-__APP_CFNAME__-dev`, `__APP_CFNAME__-dev`, `__APP_CFNAME__-staging` and `__APP_CFNAME__` on your account's `workers.dev`. Anyone with a link can open it.

**Connect Cloudflare once:** `npm run cloud -- connect` explains which two keys to create and gives them to GitHub. Setup did this already if the keys were on your computer. The first deploy then creates everything else.
