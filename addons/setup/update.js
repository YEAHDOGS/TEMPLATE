// Moves the template to the newest versions of everything it uses. The "Weekly update" workflow runs it and only keeps
// the result if real apps still build on every platform. Node built-ins only.
//   npm packages     in package.json here and in the add-ons, and the whole lockfile
//   GitHub actions   in this repo's workflows and the ones apps get
//   agent skills     in .agents/skills and .claude/skills (skills.js)
// Rust crates and Clerk's scripts need nothing: they already resolve to the newest release of their major version.
import { spawnSync } from 'node:child_process';
import { globSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { updateSkills } from './skills.js';

const ROOT = join(import.meta.dirname, '..', '..');
const PACKAGES = globSync(['package.json', 'addons/**/package.json'], { cwd: ROOT });
const WORKFLOWS = globSync(['.github/**/*.yml', 'addons/**/files/.github/**/*.yml'], { cwd: ROOT });
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies'];
const NPM_REGISTRY = 'https://registry.npmjs.org';
const GITHUB_API = 'https://api.github.com';
const STABLE_VERSION = /^\d+\.\d+\.\d+$/;
const ACTION = /uses: ([\w-]+\/[\w-]+)@v(\d+)$/gm;
const DAY_MS = 86_400_000;
// Hijacked releases are usually caught within days, so brand-new versions wait for the next week.
const MIN_AGE_DAYS = 3;
const NEWEST_ALLOWED = new Date(Date.now() - MIN_AGE_DAYS * DAY_MS);
// The parts of one release are published minutes apart.
const RELEASE_MS = 3_600_000;

/** Fetches JSON, or throws with the address that failed. */
async function getJson(url, headers = {}) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

const compareVersions = (a, b) => a.localeCompare(b, 'en', { numeric: true });

/** The newest stable version that is old enough and not withdrawn, never past what the package calls latest. */
async function newestVersion(name) {
  const { versions, time, 'dist-tags': tags } = await getJson(`${NPM_REGISTRY}/${name}`);
  return Object.keys(versions)
    .filter((version) => STABLE_VERSION.test(version) && !versions[version].deprecated && new Date(time[version]) <= NEWEST_ALLOWED && compareVersions(version, tags.latest) <= 0)
    .sort(compareVersions)
    .at(-1);
}

async function updatePackages() {
  for (const path of PACKAGES) {
    const text = readFileSync(join(ROOT, path), 'utf8');
    const pkg = JSON.parse(text);
    for (const field of DEPENDENCY_FIELDS) {
      for (const [name, range] of Object.entries(pkg[field] ?? {})) {
        const version = await newestVersion(name);
        // Never go back: a newer version may have been chosen by hand.
        if (!version || compareVersions(version, range.slice(1)) <= 0) continue;
        pkg[field][name] = `^${version}`;
        console.log(`${name} ${range} -> ^${version}`);
      }
    }
    writeFileSync(join(ROOT, path), `${JSON.stringify(pkg, null, 2)}\n`);
  }
}

async function updateActions() {
  const headers = process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {};
  const majors = new Map();
  for (const path of WORKFLOWS) {
    const text = readFileSync(join(ROOT, path), 'utf8');
    for (const [, action] of text.matchAll(ACTION)) {
      if (majors.has(action)) continue;
      const { tag_name: tag, published_at: published } = await getJson(`${GITHUB_API}/repos/${action}/releases/latest`, headers);
      majors.set(action, new Date(published) <= NEWEST_ALLOWED ? Number(tag.match(/^v(\d+)/)?.[1] ?? 0) : 0);
    }
    writeFileSync(join(ROOT, path), text.replace(ACTION, (line, action, current) => {
      if (majors.get(action) <= Number(current)) return line;
      console.log(`${action} v${current} -> v${majors.get(action)}`);
      return `uses: ${action}@v${majors.get(action)}`;
    }));
  }
}

/** Resolves every package again, including the ones other packages bring in. */
async function updateLockfile() {
  // A version somebody chose by hand can be newer than the waiting time allows. npm has to be able to see it.
  const { dependencies, devDependencies } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const published = await Promise.all(Object.entries({ ...dependencies, ...devDependencies }).map(async ([name, range]) => {
    const { time } = await getJson(`${NPM_REGISTRY}/${name}`);
    return Date.parse(time[range.slice(1)]) + RELEASE_MS;
  }));
  const cutoff = new Date(Math.max(NEWEST_ALLOWED.getTime(), ...published));
  rmSync(join(ROOT, 'package-lock.json'), { force: true });
  const command = `npm install --package-lock-only --ignore-scripts --no-audit --no-fund --before=${cutoff.toISOString()}`;
  if (spawnSync(command, { cwd: ROOT, stdio: 'inherit', shell: true }).status !== 0) throw new Error('The new versions do not fit together.');
}

await updatePackages();
await updateActions();
updateSkills(NEWEST_ALLOWED);
await updateLockfile();
