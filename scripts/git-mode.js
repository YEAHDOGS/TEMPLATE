// Git mode for AI agents: rewrites the Git mode rules in AGENTS.md and, in PR Mode, locks master on GitHub.
// `npm run git:mode` shows the current mode; `npm run git:mode -- <greenfield|pr>` switches to one.
// Node built-ins plus the GitHub CLI (`gh`), signed in as a repository admin, for the lock.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = import.meta.dirname;
const AGENTS_PATH = join(SCRIPT_DIR, '..', 'AGENTS.md');
export const GIT_MODES = JSON.parse(readFileSync(join(SCRIPT_DIR, 'git-modes.json'), 'utf8'));
const MODE_BLOCK = /<!-- git-mode(?:: ([a-z-]+))? -->\r?\n[\s\S]*?<!-- \/git-mode -->\r?\n/;
const PR_MODE = 'pr';
const ROOT_BRANCH = 'master';
// Approvals GitHub requires before a pull request can merge. Agents open pull requests under the owner's GitHub
// account and GitHub never lets authors approve their own, so the owner's merge is the approval. Raise this to 1
// once agents or other reviewers have their own GitHub accounts.
const REQUIRED_APPROVALS = 0;
const PROTECTION = {
  required_status_checks: null,
  enforce_admins: true,
  required_pull_request_reviews: { required_approving_review_count: REQUIRED_APPROVALS, dismiss_stale_reviews: true },
  restrictions: null,
  allow_force_pushes: false,
  allow_deletions: false,
};
const GH_MISSING = 'Install the GitHub CLI (gh) and run `gh auth login` to lock master on GitHub.';
const NO_GITHUB_REPO = `Create the GitHub repository and push ${ROOT_BRANCH} first.`;
const PLAN_HINT = 'A private repository on GitHub Free cannot protect branches: use GitHub Pro or Team, or make it public.';
const RETRY = 'Then run `npm run git:mode -- pr` again.';
const STILL_LOCKED = `If ${ROOT_BRANCH} was locked on GitHub it stays locked: remove its rule under Settings > Branches so agents can push to it.`;

/**
 * Returns AGENTS.md text with its Git mode block set to `mode`.
 * @param {string} text
 * @param {{ id: string, rules: string[] }} mode
 */
export function setGitMode(text, mode) {
  return text.replace(MODE_BLOCK, () => `<!-- git-mode: ${mode.id} -->\n${mode.rules.map((rule) => `- ${rule}\n`).join('')}<!-- /git-mode -->\n`);
}

/** Locks master on GitHub so only pull requests reach it, admins included. Returns true when GitHub accepted it. */
function protectMaster() {
  const repo = spawnSync('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'], { encoding: 'utf8' });
  if (repo.error) {
    console.log(`${GH_MISSING} ${RETRY}`);
    return false;
  }
  if (repo.status !== 0) {
    console.log(`${NO_GITHUB_REPO} ${RETRY}`);
    return false;
  }
  const path = `repos/${repo.stdout.trim()}/branches/${ROOT_BRANCH}/protection`;
  const result = spawnSync('gh', ['api', '--method', 'PUT', path, '--input', '-'], { input: JSON.stringify(PROTECTION), encoding: 'utf8' });
  if (result.status !== 0) {
    console.log(`GitHub refused to lock ${ROOT_BRANCH}: ${(result.stderr || result.stdout).trim()}`);
    console.log(`${NO_GITHUB_REPO} ${PLAN_HINT} ${RETRY}`);
    return false;
  }
  console.log(`Locked ${ROOT_BRANCH} on ${repo.stdout.trim()}: changes reach it only through pull requests.`);
  return true;
}

function main() {
  const [id] = process.argv.slice(2);
  const text = readFileSync(AGENTS_PATH, 'utf8');
  const current = text.match(MODE_BLOCK)?.[1];
  const ids = GIT_MODES.map((mode) => mode.id).join(', ');
  if (!current) {
    console.log('AGENTS.md has no <!-- git-mode --> block to update.');
    process.exitCode = 1;
    return;
  }
  if (!id) {
    console.log(`Git mode: ${GIT_MODES.find((mode) => mode.id === current)?.label ?? current}. Switch with \`npm run git:mode -- <${ids.replace(/, /g, '|')}>\`.`);
    return;
  }
  const mode = GIT_MODES.find((option) => option.id === id);
  if (!mode) {
    console.log(`Unknown git mode "${id}". Choose one of: ${ids}.`);
    process.exitCode = 1;
    return;
  }
  writeFileSync(AGENTS_PATH, setGitMode(text, mode));
  console.log(`Git mode: ${mode.label}. AGENTS.md updated.`);
  if (mode.id === PR_MODE && !protectMaster()) process.exitCode = 1;
  if (mode.id !== PR_MODE && current === PR_MODE) console.log(STILL_LOCKED);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
