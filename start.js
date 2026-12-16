// DOGS app setup. Run once in a fresh copy of the template: `start` (Windows), `./start.sh`, or `node start.js`.
// Asks what the app is, writes only what it needs, removes the setup files, then installs, commits and publishes it.
// Node built-ins only, so it runs before `npm install`. The work is in addons/setup/.
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';

const ROOT = import.meta.dirname;
const ADDONS_DIR = join(ROOT, 'addons');
const SETUP_PATHS = ['start.js', 'start.cmd', 'start.bat', 'start.ps1', 'start.sh', 'addons', '.github/workflows/check-template.yml', '.github/workflows/weekly-update.yml'];
const PLATFORMS = [
  { label: 'Web', value: 'web' },
  { label: 'Android', value: 'android' },
  { label: 'iOS', value: 'ios' },
  { label: 'Windows', value: 'windows' },
  { label: 'macOS', value: 'macos' },
  { label: 'Linux', value: 'linux' },
];
const DEFAULT_PLATFORMS = ['web'];
const DESKTOP_PLATFORMS = ['windows', 'macos', 'linux'];
// Every branch gets a preview whatever is picked here.
const ENVIRONMENT_SETS = [
  { environments: ['production'], summary: 'Production only: master goes live' },
  { environments: ['staging', 'production'], summary: 'Staging and production: master goes to staging, and you release it to production' },
  { environments: ['dev', 'production'], summary: 'Dev and production: one fixed address also shows the newest push' },
  { environments: ['dev', 'staging', 'production'], summary: 'Dev, staging and production' },
];
const VISIBILITIES = ['private', 'public'];
const PR_MODE = 'pr';
const APP_ID_PREFIX = 'net.dogs.';
const DEFAULT_CLOUDFLARE_NAME = 'dogs-app';
// Leaves room for the branch name in a preview's address.
const MAX_CLOUDFLARE_NAME = 36;
// Set this once on your machine and every new app joins the same Clerk app, so people have one DOGS account.
const SHARED_CLERK_KEY = process.env.DOGS_CLERK_PUBLISHABLE_KEY ?? '';
// Set these once too, and every new app's previews and deploys work from its first push.
const HAS_CLOUDFLARE_KEYS = Boolean(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID);
const NPM_INSTALL = 'npm install --no-audit --no-fund';

async function main() {
  if (!existsSync(ADDONS_DIR)) return console.log('Setup already ran here: addons/ is gone.');
  // Loaded here because setup deletes these files; a static import would fail on a second run.
  const { ask, checkMany, choose, closePrompts, COLOR, confirm, IS_TERMINAL } = await import('./addons/setup/prompts.js');
  const { commitApp, existingRemote, folderState, githubOwners, publishApp } = await import('./addons/setup/repository.js');
  const { writeApp, writeDocs, writePageMeta } = await import('./addons/setup/files.js');
  const { GIT_MODES, setGitMode } = await import('./scripts/git-mode.js');
  const note = (text) => console.log(`${COLOR.yellow}${text}${COLOR.reset}`);

  console.log(`\n${COLOR.cyan}--- DOGS app setup ---${COLOR.reset}\n`);
  const state = folderState();
  if (state === 'working') {
    closePrompts();
    return note('This is a working copy of the template with its own unpushed work. Make the app in a new folder instead (see README.md).');
  }
  if (state === 'template' && !(await confirm('This is a clone of the template. Turn this folder into a new app?', false))) {
    closePrompts();
    return console.log('Nothing changed.');
  }

  const name = (await ask('Package name', basename(ROOT).toLowerCase())).toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
  const title = await ask('App title (browser tab, window, installer)', name);
  const description = await ask('One-line description', `${title}, made by DOGS.`);
  const platforms = await checkMany('Target platforms', PLATFORMS, DEFAULT_PLATFORMS);
  if (!platforms.length) {
    closePrompts();
    return console.log('Choose at least one platform; nothing changed.');
  }
  const native = platforms.filter((platform) => platform !== 'web');

  const isDesktop = platforms.some((platform) => DESKTOP_PLATFORMS.includes(platform));

  console.log('');
  const hasTray = isDesktop && (await confirm('Taskbar icon that opens a small pop-up? (Windows, macOS, Linux)', false));
  const hasAccounts = await confirm('Does it need accounts or saved data? (Clerk sign-in, an API and a database)', true);
  const clerkKey = hasAccounts ? await ask(`Clerk publishable key ${COLOR.dim}(blank makes a new development Clerk app)${COLOR.reset}`, SHARED_CLERK_KEY) : '';

  const { environments } = await choose('Cloudflare environments (every branch also gets its own preview address)', ENVIRONMENT_SETS, (set) => set.summary);

  const gitMode = await choose('Git mode for AI agents (change it any time with `npm run git:mode`)', GIT_MODES, (mode) => `${mode.label}: ${COLOR.dim}${mode.summary}${COLOR.reset}`);

  const statements = [];
  let dataUrl = '';
  console.log('');
  if (await confirm('Add app details to AGENTS.md?', false)) {
    console.log(`${COLOR.dim}One statement per line, e.g. "Playback must survive tab switches." Blank line to finish.${COLOR.reset}`);
    for (let statement = await ask('Statement'); statement; statement = await ask('Another statement')) statements.push(statement);
    dataUrl = await ask('Data source URL (blank for none)');
  }

  // Publishing needs a person's yes: piped answers that end early must never create or push a repository.
  const remote = existingRemote();
  const owners = remote ? [] : githubOwners();
  let publish = false;
  let target = null;
  if (remote) publish = await confirm(`Commit and push the app to ${remote}?`, IS_TERMINAL);
  else if (owners.length && (publish = await confirm('Create its GitHub repository and push?', IS_TERMINAL))) {
    const owner = await choose('Where', owners, (option) => option);
    target = { repository: `${owner}/${name}`, visibility: await choose('Visibility', VISIBILITIES, (option) => option) };
  }
  const connects = Boolean(publish && HAS_CLOUDFLARE_KEYS && (await confirm('Let its GitHub Actions deploy with the Cloudflare key on this computer?', IS_TERMINAL)));
  closePrompts();

  const identifier = APP_ID_PREFIX + name.replace(/[^a-z0-9]/g, '').replace(/^(?=\d|$)/, 'app');
  const app = {
    name, title, description, platforms, native, environments, hasAccounts, hasTray, statements, dataUrl,
    values: {
      __APP_NAME__: name,
      __APP_CFNAME__: name.replace(/[^a-z0-9-]+/g, '-').replace(/^-+/, '').slice(0, MAX_CLOUDFLARE_NAME).replace(/-+$/, '') || DEFAULT_CLOUDFLARE_NAME,
      __APP_TITLE__: title,
      __APP_DESCRIPTION__: description,
      __APP_ID__: identifier,
      // Rate limit counters are shared by every Worker on the account that uses the same number.
      __APP_RATELIMIT__: String(randomInt(1_000_000, 99_999_999)),
    },
  };
  console.log(`\n${COLOR.cyan}Writing ${title}...${COLOR.reset}`);
  writeApp(app);
  writePageMeta(app);
  writeDocs(app, (text) => setGitMode(text, gitMode));
  if (hasAccounts) await connectClerk(clerkKey, native.length > 0, note);
  const { HOW_TO_CONNECT, localCredentials, recordAddress, shareCredentials } = await import('./scripts/cloud.js');
  const keys = connects ? localCredentials() : null;
  if (keys) await recordAddress(keys).catch((error) => note(error.message));
  SETUP_PATHS.forEach((path) => rmSync(join(ROOT, path), { recursive: true, force: true }));
  // The template's lockfile doesn't cover the add-ons; installing writes the app's own, which CI needs.
  rmSync(join(ROOT, 'package-lock.json'), { force: true });

  console.log(`${COLOR.cyan}Installing packages...${COLOR.reset}`);
  const installed = spawnSync(NPM_INSTALL, { cwd: ROOT, stdio: 'inherit', shell: true }).status === 0;
  if (!installed) note(`npm install failed. Run \`${NPM_INSTALL}\`, then commit package-lock.json.`);

  if (!commitApp(title)) note('Git could not commit the app; commit it yourself.');
  else if (publish) {
    // The keys have to be on GitHub before the push that uses them.
    const problem = publishApp(target, () => keys && shareCredentials(keys));
    if (problem) note(problem);
    else if (gitMode.id === PR_MODE) spawnSync(process.execPath, ['scripts/git-mode.js', PR_MODE], { cwd: ROOT, stdio: 'inherit' });
  }

  if (!keys) console.log(`\n${COLOR.yellow}One step left for previews and deploys.${COLOR.reset} ${HOW_TO_CONNECT}`);
  console.log(`\n${COLOR.green}${title} is ready.${COLOR.reset}`);
  console.log(`  npm run dev${native.length ? '         in the browser\n  npm run tauri:dev   in the desktop app' : ''}\n`);
}

/** Connects the app to the given Clerk app, or makes a development one. Offline, it says what to run later. */
async function connectClerk(givenKey, hasNative, note) {
  const { allowNative, createDevApp, isPublishableKey, setKey } = await import('./scripts/clerk.js');
  if (givenKey && !isPublishableKey(givenKey)) {
    note('That is not a Clerk publishable key (pk_test_... or pk_live_...), so a development Clerk app is used instead.');
    givenKey = '';
  }
  try {
    if (givenKey) {
      setKey(givenKey);
      if (hasNative) note('So people can sign in on desktop and mobile, run `npm run clerk -- native` once with CLERK_SECRET_KEY set.');
      return;
    }
    const { publishableKey, secretKey, claimUrl } = await createDevApp();
    setKey(publishableKey);
    if (hasNative) await allowNative(secretKey);
    note(`Made a development Clerk app. Open this link to put it in your Clerk account:\n  ${claimUrl}\n  (also saved in clerk.local, which Git ignores)`);
  } catch (error) {
    note(`Clerk is not connected yet: ${error.message}\n  Get a key at dashboard.clerk.com, then run \`npm run clerk -- key <pk_...>\`.`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
