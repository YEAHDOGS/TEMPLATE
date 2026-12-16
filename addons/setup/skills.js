// The design and Svelte skills every app comes with, copied from their makers' own repositories. `.agents/skills` is
// where Codex, Gemini, Muse and most other agents look; Claude only looks in `.claude/skills`, so it gets a copy.
// The weekly update runs this. By hand: `node addons/setup/skills.js`.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const SHARED = '.agents/skills';
const CLAUDE = '.claude/skills';
const LICENSES = '.agents/licenses';
// The commit each source is at.
const VERSIONS_PATH = join(ROOT, '.agents', 'skills.json');
/**
 * `from` is where a source keeps its skills. A source that writes a separate version for Claude says where in `claude`.
 * Emil Kowalski's pick-ui-library stays out: it recommends React packages to install.
 * @type {{ repository: string, from: string, claude?: string, skills: string[], licenses: string[] }[]}
 */
const SOURCES = [
  { repository: 'pbakaus/impeccable', from: SHARED, claude: CLAUDE, skills: ['impeccable'], licenses: ['LICENSE', 'NOTICE.md'] },
  {
    repository: 'emilkowalski/skills',
    from: 'skills',
    skills: [
      'animation-performance', 'animation-vocabulary', 'apple-design', 'break-ui', 'choreograph', 'emil-design-eng', 'find-animation-opportunities',
      'gestures', 'improve-animations', 'interrupt-ui', 'mobile-native', 'prototype', 'review-animations',
    ],
    licenses: ['LICENSE'],
  },
  { repository: 'sveltejs/ai-tools', from: 'tools/skills', skills: ['svelte-code-writer', 'svelte-core-bestpractices'], licenses: ['LICENSE'] },
];

/** Runs Git in a folder. Returns its output, or null when it fails. */
function git(cwd, ...args) {
  const { status, stdout } = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return status === 0 ? stdout.trim() : null;
}

/** Replaces a folder with a fresh copy, so files their makers deleted go too. */
function replaceFolder(from, to) {
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
}

/**
 * Moves every skill to the newest version that was published before `cutoff`, and never to an older one than now.
 * @param {Date} cutoff
 */
export function updateSkills(cutoff) {
  const versions = existsSync(VERSIONS_PATH) ? JSON.parse(readFileSync(VERSIONS_PATH, 'utf8')) : {};
  const folder = mkdtempSync(join(tmpdir(), 'dogs-skills-'));
  try {
    for (const { repository, from, claude = from, skills, licenses } of SOURCES) {
      const name = repository.replace('/', '-');
      const clone = join(folder, name);
      if (git(folder, '-c', 'core.autocrlf=false', 'clone', '--quiet', '--filter=blob:none', '--no-checkout', `https://github.com/${repository}`, clone) === null) throw new Error(`Could not download ${repository}.`);
      const current = versions[repository];
      const newest = git(clone, 'rev-list', '-1', `--before=${cutoff.toISOString()}`, 'HEAD');
      if (!newest || newest === current) continue;
      if (current && git(clone, 'merge-base', '--is-ancestor', newest, current) !== null) continue;
      if (git(clone, '-c', 'core.autocrlf=false', 'checkout', '--quiet', newest) === null) throw new Error(`Could not read ${repository}.`);

      for (const skill of skills) {
        if (!existsSync(join(clone, from, skill, 'SKILL.md'))) throw new Error(`${repository} no longer has the skill ${skill}.`);
        replaceFolder(join(clone, from, skill), join(ROOT, SHARED, skill));
        replaceFolder(join(clone, claude, skill), join(ROOT, CLAUDE, skill));
      }
      mkdirSync(join(ROOT, LICENSES), { recursive: true });
      for (const license of licenses) cpSync(join(clone, license), join(ROOT, LICENSES, `${name}-${license}`));
      versions[repository] = newest;
      console.log(`${repository} ${current?.slice(0, 7) ?? 'new'} -> ${newest.slice(0, 7)}`);
    }
    writeFileSync(VERSIONS_PATH, `${JSON.stringify(versions, null, 2)}\n`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) updateSkills(new Date());
