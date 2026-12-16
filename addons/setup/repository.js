// Git and GitHub for start.js: tells a fresh copy from the template's own checkout, starts the app's history, and
// creates or fills its GitHub repository. Node built-ins plus the GitHub CLI (`gh`) when it is installed.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { templateCommits } from '../../scripts/template.js';

const ROOT = join(import.meta.dirname, '..', '..');
const ROOT_BRANCH = 'master';
const TEMPLATE_REMOTE = /[/:](YEAHDOGS\/TEMPLATE|[^/]+\/svelte-template)(\.git)?$/i;
// Windows doesn't keep the mark that lets Macs and Linux run a file, so it is set again in the app's first commit.
const EXECUTABLES = ['.agents/skills/impeccable/scripts/impeccable', '.claude/skills/impeccable/scripts/impeccable'];
const DEFAULT_OWNER = 'YEAHDOGS';
// Setup's own commit carries the company, never the identity of whoever ran it.
const IDENTITY = ['-c', 'user.name=DOGS', '-c', 'user.email=YEAHDOGS@users.noreply.github.com'];

/** Runs a command in the project and returns its output, or null when it fails or isn't installed. */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
  return result.status === 0 ? (result.stdout ?? '').trim() : null;
}
const git = (...args) => run('git', args);

/**
 * What this folder is: `fresh` (no Git), `template` (a clone of the template, safe to turn into an app), `working`
 * (a template checkout holding work that exists nowhere else), or `app` (a repository of its own).
 */
export function folderState() {
  if (!existsSync(join(ROOT, '.git'))) return 'fresh';
  if (!TEMPLATE_REMOTE.test(git('remote', 'get-url', 'origin') ?? '')) return 'app';
  const hasOwnWork = git('status', '--porcelain') !== '' || git('log', '--branches', '--not', '--remotes', '--format=%h') !== '' || git('stash', 'list') !== '';
  return hasOwnWork ? 'working' : 'template';
}

/**
 * The template commit this folder came from. A repository GitHub made from the template has a history of its own, so the
 * commit is recognized by its files. Empty when GitHub can't be reached.
 */
export async function templateCommit() {
  const commits = await templateCommits().catch(() => []);
  const tree = git('rev-parse', 'HEAD^{tree}');
  return (commits.find(({ commit }) => commit.tree.sha === tree) ?? commits[0])?.sha ?? '';
}

/** The app repository's remote, when the folder already has one. */
export function existingRemote() {
  return folderState() === 'app' ? git('remote', 'get-url', 'origin') : null;
}

/** Accounts the signed-in GitHub CLI can create repositories in, DOGS first; empty without the CLI. */
export function githubOwners() {
  const login = run('gh', ['api', 'user', '--jq', '.login']);
  if (!login) return [];
  const organizations = (run('gh', ['api', '--paginate', 'user/orgs', '--jq', '.[].login']) ?? '').split(/\r?\n/).filter(Boolean);
  return [...organizations, login].sort((a, b) => Number(b === DEFAULT_OWNER) - Number(a === DEFAULT_OWNER));
}

/**
 * Commits the new app on master, starting new history unless the folder already has its own.
 * @param {string} title
 * @returns {boolean} False when Git isn't installed or refused.
 */
export function commitApp(title) {
  // A template clone was checked by folderState() before setup changed anything, so its history exists on GitHub.
  if (TEMPLATE_REMOTE.test(git('remote', 'get-url', 'origin') ?? '')) rmSync(join(ROOT, '.git'), { recursive: true, force: true });
  if (!existsSync(join(ROOT, '.git')) && git('init', '--initial-branch', ROOT_BRANCH) === null) return false;
  if (git('symbolic-ref', '--short', 'HEAD') === 'main') git('branch', '-m', 'main', ROOT_BRANCH);
  git('add', '--all');
  git('update-index', '--chmod=+x', ...EXECUTABLES);
  return git(...IDENTITY, 'commit', '--quiet', '--message', `Create ${title} from the DOGS template`) !== null;
}

/**
 * Creates the GitHub repository if it doesn't exist and pushes master. Never touches a repository that has content.
 * @param {{ repository: string, visibility: string } | null} target Null pushes to the existing remote.
 * @param {() => void} beforePush Runs once the repository exists.
 * @returns {string} What went wrong, or an empty string.
 */
export function publishApp(target, beforePush) {
  if (target) {
    const isEmpty = run('gh', ['repo', 'view', target.repository, '--json', 'isEmpty', '--jq', '.isEmpty']);
    if (isEmpty === 'false') return `${target.repository} already has content, so nothing was pushed.`;
    if (isEmpty === null && run('gh', ['repo', 'create', target.repository, `--${target.visibility}`]) === null) return `GitHub refused to create ${target.repository}.`;
    git('remote', 'remove', 'origin');
    git('remote', 'add', 'origin', `https://github.com/${target.repository}.git`);
  }
  try {
    beforePush();
  } catch {
    return 'GitHub refused the Cloudflare keys, so nothing was pushed. Run `npm run cloud -- connect`, then push.';
  }
  return git('push', '--quiet', '--set-upstream', 'origin', ROOT_BRANCH) === null ? `The push failed. Run \`git push -u origin ${ROOT_BRANCH}\` to see why.` : '';
}
