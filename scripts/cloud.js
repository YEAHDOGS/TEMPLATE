// Everything that puts this app on Cloudflare. GitHub Actions runs it on every push; it works the same from a laptop.
//   npm run cloud                              this app's environments
//   npm run cloud -- preview                   puts this branch online at its own address
//   npm run cloud -- enable|disable <env>      staging or dev; production is always on
//   npm run cloud -- connect                   lets this repo's GitHub Actions deploy
//   npm run cloud -- deploy <env>              dev, staging or production
//   npm run cloud -- remove <branch>           deletes a branch's preview
// Node built-ins, Wrangler, and the GitHub CLI (`gh`) for `connect` and `remove`.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const PACKAGE_PATH = join(ROOT, 'package.json');
const WRANGLER_CONFIG_PATH = join(ROOT, 'wrangler.jsonc');
const PREVIEW_CONFIG = 'wrangler.preview.jsonc'; // Written on each preview and ignored by Git.
const KEYS_PATH = join(ROOT, 'environments.json');
const REPORT_PATH = join(ROOT, '.wrangler', 'report.ndjson');
const WRANGLER_BIN = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const WRANGLER_PACKAGE = 'wrangler@4';
const VITE_BIN = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const IS_WINDOWS = process.platform === 'win32';

const ROOT_BRANCH = 'master';
const DEV = 'dev';
const STAGING = 'staging';
const PRODUCTION = 'production';
const OPTIONAL_ENVIRONMENTS = [DEV, STAGING];
// Vite's modes, which are also the keys of environments.json. Previews are built like dev.
const MODES = { [DEV]: 'development', [STAGING]: 'staging', [PRODUCTION]: 'production' };
const DATABASE_BINDING = 'DB';
// Previews only accept a database by ID, so it is looked up by name and filled in at deploy time.
const DATABASE_ID_SLOT = 'FILLED_IN_ON_DEPLOY';
// A preview's name is the first part of its address, and an address part holds 63 characters.
const MAX_ADDRESS_PART = 63;
const HASH_LENGTH = 6;
// Apps without accounts or data are static files on Cloudflare Pages; the rest are Workers. The config says which.
const PAGES_SETTING = '"pages_build_output_dir"';
// Pages cuts the branch part of an address here.
const MAX_PAGES_NAME = 28;
const CREDENTIALS = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'];
const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4';
export const HOW_TO_CONNECT = `GitHub needs two values from dash.cloudflare.com to deploy this app:
  CLOUDFLARE_API_TOKEN   My Profile > API Tokens > Create > "Edit Cloudflare Workers", plus Account > D1 and
                         Account > Cloudflare Pages, both Edit
  CLOUDFLARE_ACCOUNT_ID  Workers & Pages > Account ID
Set both as environment variables on this computer, then run \`npm run cloud -- connect\`.
Every app you make on this computer from then on is connected during setup.`;

const read = (path) => readFileSync(path, 'utf8');
const wranglerConfig = () => read(WRANGLER_CONFIG_PATH);
const appName = () => wranglerConfig().match(/"name":\s*"([^"]+)"/)?.[1] ?? '';
const isStatic = () => wranglerConfig().includes(PAGES_SETTING);
const hasDatabase = () => wranglerConfig().includes('"d1_databases"');
/** Environments this app uses, from package.json. @returns {string[]} */
const enabledEnvironments = () => JSON.parse(read(PACKAGE_PATH)).environments;

/** Runs a command and stops the script with its exit code if it fails. */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], encoding: 'utf8', ...options });
  if (result.status !== 0) throw new Error(`Stopped: \`${[command, ...args].join(' ')}\` failed.`);
  return result.stdout;
}

/** Runs the app's own Wrangler, or the latest one in apps that only need it to deploy. */
function wrangler(args, options = {}) {
  mkdirSync(join(ROOT, '.wrangler'), { recursive: true });
  const env = { ...process.env, WRANGLER_OUTPUT_FILE_PATH: REPORT_PATH, WRANGLER_HIDE_BANNER: 'true' };
  if (existsSync(WRANGLER_BIN)) return run(process.execPath, [WRANGLER_BIN, ...args], { env, ...options });
  const npx = ['--yes', WRANGLER_PACKAGE, ...args];
  // npx is a batch file on Windows, which only a shell can run. Every argument is made of safe characters.
  return IS_WINDOWS ? run(['npx', ...npx].join(' '), [], { env, shell: true, ...options }) : run('npx', npx, { env, ...options });
}

/** What Wrangler's last deploy of this type reported. */
const lastReport = (type) => read(REPORT_PATH).trim().split('\n').map((line) => JSON.parse(line)).findLast((entry) => entry.type === type);

/**
 * A branch's name as part of an address: lowercase letters, digits and dashes, cut to fit.
 * @param {string} branch
 */
export function previewName(branch) {
  const name = branch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'branch';
  const room = isStatic() ? MAX_PAGES_NAME : MAX_ADDRESS_PART - `-${appName()}-${DEV}`.length;
  if (name.length <= room) return name;
  // Two long names can share a beginning, so the end is replaced with a code that stays unique.
  const code = createHash('sha256').update(branch).digest('hex').slice(0, HASH_LENGTH);
  return `${name.slice(0, room - HASH_LENGTH - 1).replace(/-+$/, '')}-${code}`;
}

const build = (environment) => run(process.execPath, [VITE_BIN, 'build', '--mode', MODES[environment]]);
const wranglerEnv = (environment) => `--env=${environment === PRODUCTION ? '' : environment}`;

/** Finds the environment's database by name, creating it the first time, and applies new migrations. Returns its ID. */
function prepareDatabase(environment) {
  const name = `${appName()}-${environment}`;
  const find = () => JSON.parse(wrangler(['d1', 'info', name, '--json'], { stdio: ['ignore', 'pipe', 'ignore'] })).uuid;
  let id;
  try {
    id = find();
  } catch {
    wrangler(['d1', 'create', name, '--update-config=false']);
    id = find();
  }
  wrangler(['d1', 'migrations', 'apply', DATABASE_BINDING, '--remote', wranglerEnv(environment)]);
  return id;
}

/** The app's Pages project, or undefined before the first deploy. */
function pagesProject() {
  const projects = JSON.parse(wrangler(['pages', 'project', 'list', '--json'], { stdio: ['ignore', 'pipe', 'inherit'] }));
  return projects.find((project) => project['Project Name'] === appName());
}

/** Puts the built files on Pages under a branch name and returns their address. master is production. */
function deployPages(branch) {
  // --force: without it Wrangler turns a new Pages project into a Worker when an AI agent runs the command.
  if (!pagesProject()) wrangler(['pages', 'project', 'create', appName(), '--production-branch', ROOT_BRANCH, '--force']);
  wrangler(['pages', 'deploy', '--project-name', appName(), '--branch', branch, '--commit-dirty=true']);
  if (branch !== ROOT_BRANCH) return lastReport('pages-deploy-detailed').alias;
  return `https://${pagesProject()['Project Domains'].split(', ').at(-1)}`;
}

/** Deploys an environment to its fixed address and returns that address. */
function deploy(environment) {
  build(environment);
  if (isStatic()) return deployPages(environment === PRODUCTION ? ROOT_BRANCH : environment);
  if (hasDatabase()) prepareDatabase(environment);
  wrangler(['deploy', wranglerEnv(environment)]);
  return lastReport('deploy').targets[0];
}

/** Puts a branch online at its own address, with the dev environment's test data, and returns the address. */
function preview(branch) {
  build(DEV);
  if (isStatic()) return deployPages(previewName(branch));
  const databaseId = hasDatabase() ? prepareDatabase(DEV) : '';
  writeFileSync(join(ROOT, PREVIEW_CONFIG), wranglerConfig().replaceAll(DATABASE_ID_SLOT, databaseId));
  wrangler(['preview', '--config', PREVIEW_CONFIG, wranglerEnv(DEV), '--name', previewName(branch)]);
  return lastReport('preview').preview_urls[0];
}

/** Deletes every Pages deployment of a branch. */
function removePages(branch) {
  const list = wrangler(['pages', 'deployment', 'list', '--project-name', appName(), '--environment', 'preview', '--json'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const deployments = JSON.parse(list).filter((deployment) => deployment.Branch === branch);
  for (const { Id } of deployments) wrangler(['pages', 'deployment', 'delete', Id, '--project-name', appName(), '--force']);
}

/** Deletes a branch's preview and its app downloads. Either may not exist. */
function remove(branch) {
  const attempt = (action) => {
    try {
      action();
    } catch (error) {
      console.log(error.message);
    }
  };
  if (isStatic()) attempt(() => removePages(previewName(branch)));
  else attempt(() => wrangler(['preview', 'delete', wranglerEnv(DEV), '--name', previewName(branch), '--skip-confirmation']));
  attempt(() => run('gh', ['release', 'delete', `preview-${previewName(branch)}`, '--cleanup-tag', '--yes']));
}

/**
 * What GitHub Actions does after the tests pass. A branch gets a preview (and the dev address when it is on). master
 * goes to staging when that is on, and otherwise to production. Running the workflow by hand on master releases to
 * production.
 */
function deployFromActions() {
  const { GITHUB_REF_NAME: branch = '', GITHUB_EVENT_NAME: event, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  const report = (line) => GITHUB_STEP_SUMMARY && appendFileSync(GITHUB_STEP_SUMMARY, `${line}\n`);
  const output = (name, value) => GITHUB_OUTPUT && appendFileSync(GITHUB_OUTPUT, `${name}=${value}\n`);
  output('name', previewName(branch));
  if (!process.env.CLOUDFLARE_API_TOKEN) {
    build(PRODUCTION);
    console.log('::warning::Not deployed: this repository has no Cloudflare secrets. Run `npm run cloud -- connect`.');
    return;
  }
  const environments = enabledEnvironments();
  if (branch === ROOT_BRANCH) {
    const environment = event === 'push' && environments.includes(STAGING) ? STAGING : PRODUCTION;
    const address = deploy(environment);
    output('url', address);
    output('label', environment);
    return report(`**${environment}**: ${address}`);
  }
  const address = preview(branch);
  output('url', address);
  output('label', 'preview');
  report(`**Preview of ${branch}**: ${address}`);
  if (environments.includes(DEV)) report(`**dev**, always the newest push: ${deploy(DEV)}`);
}

/** The Cloudflare keys set on this computer, or null. */
export function localCredentials() {
  const [token, accountId] = CREDENTIALS.map((name) => process.env[name]);
  return token && accountId ? { token, accountId } : null;
}

/**
 * Writes the production address native apps call, when the app has an API and no address was chosen yet.
 * Also proves the keys work.
 * @param {{ token: string, accountId: string }} credentials
 */
export async function recordAddress({ token, accountId }) {
  const response = await fetch(`${CLOUDFLARE_API}/accounts/${accountId}/workers/subdomain`, { headers: { Authorization: `Bearer ${token}` } });
  const answer = await response.json();
  if (!answer.success) throw new Error(`Cloudflare refused the key: ${answer.errors?.[0]?.message ?? response.status}`);
  if (!existsSync(KEYS_PATH)) return;
  const keys = JSON.parse(read(KEYS_PATH));
  if (keys.production.apiUrl) return;
  keys.production.apiUrl = `https://${appName()}.${answer.result.subdomain}.workers.dev`;
  writeFileSync(KEYS_PATH, `${JSON.stringify(keys, null, 2)}\n`);
}

/** Saves the Cloudflare keys as GitHub Actions secrets. They go through stdin, so they never show in a process list. */
export function shareCredentials({ token, accountId }) {
  const values = [token, accountId];
  CREDENTIALS.forEach((name, index) => run('gh', ['secret', 'set', name], { input: values[index], stdio: ['pipe', 'ignore', 'inherit'] }));
}

async function connect() {
  const credentials = localCredentials();
  if (!credentials) return console.log(HOW_TO_CONNECT);
  await recordAddress(credentials);
  shareCredentials(credentials);
  console.log('Connected. From the next push, every branch gets a preview and master deploys. Commit environments.json if it changed.');
}

function setEnvironment(environment, isOn) {
  const pkg = JSON.parse(read(PACKAGE_PATH));
  const kept = pkg.environments.filter((name) => name !== environment);
  pkg.environments = isOn ? [environment, ...kept] : kept;
  writeFileSync(PACKAGE_PATH, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`${environment} is ${isOn ? 'on' : 'off'}. Commit package.json; the next push uses it.`);
}

function showEnvironments() {
  const isOn = (environment) => enabledEnvironments().includes(environment);
  console.log(`${appName()} on Cloudflare
  previews    always on: every branch, at its own address
  dev         ${isOn(DEV) ? 'on: the newest push, at one fixed address' : 'off'}
  staging     ${isOn(STAGING) ? 'on: master, before it is released' : 'off'}
  production  always on: ${isOn(STAGING) ? 'released by running the Deploy workflow by hand' : 'master'}`);
}

async function main([command, argument]) {
  if (!command) return showEnvironments();
  if (command === 'ci') return deployFromActions();
  if (command === 'connect') return connect();
  if (command === 'preview') {
    const branch = argument ?? run('git', ['branch', '--show-current'], { stdio: ['ignore', 'pipe', 'inherit'] }).trim();
    return console.log(`\n${branch}: ${preview(branch)}`);
  }
  if (command === 'remove' && argument && argument !== ROOT_BRANCH) return remove(argument);
  if (command === 'deploy' && argument in MODES) return console.log(`\n${argument}: ${deploy(argument)}`);
  if (['enable', 'disable'].includes(command) && OPTIONAL_ENVIRONMENTS.includes(argument)) return setEnvironment(argument, command === 'enable');
  throw new Error('Use preview, enable|disable <dev|staging>, connect, deploy <dev|staging|production> or remove <branch>.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  rmSync(REPORT_PATH, { force: true });
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
