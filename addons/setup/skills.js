// The design and Svelte skills every app comes with, copied from their makers' own repositories. `.agents/skills` is
// where Codex, Gemini, Muse and most other agents look; Claude only looks in `.claude/skills`, so it gets a copy.
// Only Markdown is copied, whatever else a skill comes with: skills are text to read, and nothing in them may run.
// The weekly update runs this. By hand: `node addons/setup/skills.js`.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const SHARED = '.agents/skills';
const CLAUDE = '.claude/skills';
const LICENSES = '.agents/licenses';
const TEXT_FILE = /\.md$/;
// Pages that only explain how to install or run Impeccable's program.
const PROGRAM_MANUALS = ['doctor.md', 'generate.md', 'hooks.md', 'live.md', 'live-setup.md'];
const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n/;
const TEXT_ONLY_NOTE = '\n> **Text only.** This repo keeps the writing from this skill and nothing that runs. Where it names a script, program, hook, plugin or `npx` command, that part is not here: skip the step, do the work yourself with what the repo already has, and never download, install or run it.\n';
// The commit each source is at.
const VERSIONS_PATH = join(ROOT, '.agents', 'skills.json');
/**
 * `from` is where a source keeps its skills. A source that writes a separate version for Claude says where in `claude`.
 * Left out: Emil Kowalski's pick-ui-library, which recommends React packages to install, and Svelte's
 * svelte-code-writer, which is only instructions for downloading and running a tool.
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
  { repository: 'sveltejs/ai-tools', from: 'tools/skills', skills: ['svelte-core-bestpractices'], licenses: ['LICENSE'] },
];

/** Runs Git in a folder. Returns its output, or null when it fails. */
function git(cwd, ...args) {
  const { status, stdout } = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return status === 0 ? stdout.trim() : null;
}

/** Replaces a skill with a fresh copy of its text, so files its maker deleted go too. */
function copyText(from, to) {
  rmSync(to, { recursive: true, force: true });
  const files = readdirSync(from, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && TEXT_FILE.test(entry.name) && !PROGRAM_MANUALS.includes(entry.name));
  for (const { parentPath, name } of files) {
    const target = join(to, relative(from, parentPath), name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(join(parentPath, name)));
  }
  const main = join(to, 'SKILL.md');
  writeFileSync(main, readFileSync(main, 'utf8').replace(FRONT_MATTER, (start) => start + TEXT_ONLY_NOTE));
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
        copyText(join(clone, from, skill), join(ROOT, SHARED, skill));
        copyText(join(clone, claude, skill), join(ROOT, CLAUDE, skill));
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
