// Keeps an app in touch with the DOGS template it was made from. Nothing changes until somebody asks for it.
//   npm run template             says what is new in the template; `npm run dev` says it too
//   npm run template -- update   brings it in, keeping the app's own changes. Commit it with the next change.
// template.json holds the template commit the app is on and the answers given at setup. Updating makes the app twice
// from those answers, with that commit and with the newest one, and applies the difference. Node built-ins and Git only.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const RECORD_FILE = 'template.json';
const RECORD_PATH = join(ROOT, RECORD_FILE);
const PACKAGE_FILE = 'package.json';
const REPOSITORY = 'YEAHDOGS/TEMPLATE';
const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;
const COMMITS_URL = `https://api.github.com/repos/${REPOSITORY}/commits?sha=master&per_page=100`;
const TIMEOUT_MS = 5_000;
const MAX_LISTED = 5;
const UPDATE_COMMAND = 'npm run template -- update';
const NPM_INSTALL = 'npm install --no-audit --no-fund';
const VERSION_RANGE = /^\^\d/;
// `git merge-file` answers with the number of conflicts, or this and up when it can't merge at all.
const MERGE_FAILED = 128;

/** The template's newest commits, newest first. Throws when GitHub can't be reached. */
export async function templateCommits() {
  const response = await fetch(COMMITS_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
  return /** @type {Promise<{ sha: string, commit: { message: string, tree: { sha: string } } }[]>} */ (response.json());
}

/** What is new in the template, ready to print. Empty when there is nothing, offline, or in the template itself. */
export async function templateNews() {
  if (!existsSync(RECORD_PATH)) return '';
  const commits = await templateCommits().catch(() => []);
  const current = commits.findIndex(({ sha }) => sha === JSON.parse(readFileSync(RECORD_PATH, 'utf8')).commit);
  const fresh = current < 0 ? commits : commits.slice(0, current);
  if (!fresh.length) return '';
  const titles = fresh.slice(0, MAX_LISTED).map(({ commit }) => `  - ${commit.message.split('\n')[0]}`);
  if (fresh.length > MAX_LISTED) titles.push(`  - and ${current < 0 ? 'many' : fresh.length - MAX_LISTED} more`);
  return `The DOGS template has updates for this app:\n${titles.join('\n')}\n  Bring them in with your next change: ${UPDATE_COMMAND}\n`;
}

/** Runs Git and returns its output, or throws with what it said. */
function git(cwd, ...args) {
  const { status, stdout, stderr } = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (status !== 0) throw new Error(`git ${args[0]} failed: ${stderr?.trim()}`);
  return stdout.trim();
}

/** Makes this app from scratch with one version of the template, and returns the folder. */
function makeApp(clone, folder, commit) {
  git(clone, 'worktree', 'add', '--quiet', '--detach', folder, commit);
  const { status, stderr } = spawnSync(process.execPath, ['addons/setup/generate.js', RECORD_PATH], { cwd: folder, encoding: 'utf8' });
  if (status !== 0) throw new Error(`The template at ${commit} could not make this app: ${stderr}`);
  return folder;
}

const listFiles = (folder) => readdirSync(folder, { recursive: true, encoding: 'utf8' })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => path !== '.git' && path !== RECORD_FILE && statSync(join(folder, path)).isFile());

const readOrNull = (path) => (existsSync(path) ? readFileSync(path) : null);
const isSame = (a, b) => (a && b ? a.equals(b) : a === b);

/**
 * Brings the template's changes to package.json into the app's, entry by entry. A version the app already raised
 * further stays, and so does anything else the app changed itself.
 * @returns {string[]} Entries both sides changed.
 */
function mergePackage(before, after) {
  const read = (folder) => JSON.parse(readFileSync(join(folder, PACKAGE_FILE), 'utf8'));
  const [app, old, next] = [ROOT, before, after].map(read);
  const clashes = [];
  for (const field of Object.keys({ ...old, ...next }).filter((name) => [old, next].some((pkg) => pkg[name]?.constructor === Object))) {
    const [mine, was, now] = [app, old, next].map((pkg) => pkg[field] ?? {});
    for (const key of Object.keys({ ...was, ...now })) {
      if (was[key] === now[key] || mine[key] === now[key]) continue;
      if (mine[key] === was[key]) mine[key] = now[key];
      else if (VERSION_RANGE.test(mine[key]) && VERSION_RANGE.test(now[key])) mine[key] = [mine[key], now[key]].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[1];
      else if (mine[key] !== undefined) clashes.push(`${PACKAGE_FILE}: ${field}.${key} (the template has ${now[key] ?? 'removed it'})`);
    }
    if (Object.keys(mine).length) app[field] = mine;
  }
  writeFileSync(join(ROOT, PACKAGE_FILE), `${JSON.stringify(app, null, 2)}\n`);
  return clashes;
}

/**
 * Applies what changed in one file between two versions of the template.
 * @returns {string} What needs a person, or an empty string.
 */
function mergeFile(path, before, after) {
  const [mine, was, now] = [ROOT, before, after].map((folder) => readOrNull(join(folder, path)));
  if (isSame(was, now) || isSame(mine, now)) return '';
  if (isSame(mine, was)) {
    if (!now) rmSync(join(ROOT, path));
    else {
      mkdirSync(dirname(join(ROOT, path)), { recursive: true });
      writeFileSync(join(ROOT, path), now);
    }
    return '';
  }
  if (!mine) return ''; // The app deleted it, so it doesn't want the update either.
  if (!now) return `${path}: the template removed it, but the app changed it. Delete it if nothing needs it`;
  if (!was) return `${path}: the template added a file with this name. Compare it at ${REPOSITORY_URL}`;
  const { status, stdout } = spawnSync('git', ['merge-file', '-p', '-L', 'app', '-L', 'before', '-L', 'template', join(ROOT, path), join(before, path), join(after, path)]);
  if (status === null || status >= MERGE_FAILED) return `${path}: both changed it and it can't be merged. The app's version stays`;
  writeFileSync(join(ROOT, path), stdout);
  return status ? `${path}: both changed the same lines. Look for <<<<<<<` : '';
}

/** Brings the app up to the newest template. Leaves the result uncommitted, to look at. */
function update() {
  if (!existsSync(RECORD_PATH)) throw new Error(`There is no ${RECORD_FILE} here, so this app's template version is unknown.`);
  if (git(ROOT, 'status', '--porcelain')) throw new Error('Commit your work first, so the update can be told apart from it.');
  const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8'));
  const folder = mkdtempSync(join(tmpdir(), 'dogs-template-'));
  try {
    const clone = join(folder, 'clone');
    git(folder, 'clone', '--quiet', '--no-checkout', '--branch', 'master', REPOSITORY_URL, clone);
    const newest = git(clone, 'rev-parse', 'HEAD');
    if (newest === record.commit) return console.log('Already on the newest template.');
    const before = makeApp(clone, join(folder, 'before'), record.commit);
    const after = makeApp(clone, join(folder, 'after'), newest);
    const paths = [...new Set([...listFiles(before), ...listFiles(after)])].filter((path) => path !== PACKAGE_FILE);
    const problems = [...mergePackage(before, after), ...paths.map((path) => mergeFile(path, before, after)).filter(Boolean)];
    writeFileSync(RECORD_PATH, `${JSON.stringify({ ...record, commit: newest }, null, 2)}\n`);
    if (spawnSync(NPM_INSTALL, { cwd: ROOT, stdio: 'inherit', shell: true }).status !== 0) problems.push(`npm install failed. Run \`${NPM_INSTALL}\` to see why`);
    console.log(`\n${git(ROOT, 'status', '--short') || 'No files changed.'}\n`);
    if (!problems.length) return console.log('The app is on the newest template. Check that it still works, then commit.');
    console.log(`These need a look before you commit:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    process.exitCode = 1;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'update') update();
    else console.log((await templateNews()) || 'Nothing new in the template, or GitHub is out of reach.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
