// Writes the new app's files for start.js: copies the chosen add-ons and fills in names. Node built-ins only.
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const ADDONS_DIR = join(ROOT, 'addons');
// Windows and macOS don't allow these in the name of an installed app.
const NOT_IN_FILE_NAMES = /[/\\:*?"<>|]/g;
const JSON_LIKE = ['.json', '.jsonc', '.toml'];
const MARKER = (name) => new RegExp(`[ \\t]*<!-- setup:${name} -->\\r?\\n(?:[\\s\\S]*?[ \\t]*<!-- /setup:${name} -->\\r?\\n)?`);
// The taskbar icon's one switch, and what its pop-up says in the template's own demo app.
const TRAY_SWITCH = /^ *"trayIcon": .*\n/m;
const TRAY_MESSAGE = "'This is the template.'";
const TEMPLATE_PACKAGE = 'template';
const TEMPLATE_NAME = /"name": "template"/;
const TEMPLATE_CREDIT = 'Created from the DOGS template.';
const DATA_RULE = 'Stay inside the free tier: cache responses, lazy load, and keep data locally so each visitor makes as few requests as possible.';

const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const write = (path, text) => writeFileSync(join(ROOT, path), text);
const readAddon = (path) => readFileSync(join(ADDONS_DIR, path), 'utf8');

/**
 * Fills __APP_*__ placeholders in text, escaped for the kind of file it goes in.
 * @param {string} text
 * @param {Record<string, string>} values
 * @param {string} [extension]
 */
export function fill(text, values, extension = '') {
  const escape = JSON_LIKE.includes(extension) ? (value) => JSON.stringify(value).slice(1, -1) : (value) => value;
  return text.replace(/__APP_[A-Z]+__/g, (token) => escape(values[token] ?? token));
}

const fillFile = (path, values) => write(path, fill(read(path), values, extname(path)));

/** Copies an add-on's files and merges its scripts and dependencies into package.json. */
function addAddon(pkg, name, values, filesDir = 'files') {
  cpSync(join(ADDONS_DIR, name, filesDir), ROOT, { recursive: true });
  const manifest = join(name, 'package.json');
  const extra = existsSync(join(ADDONS_DIR, manifest)) ? JSON.parse(fill(readAddon(manifest), values)) : {};
  for (const field of Object.keys(extra)) pkg[field] = Object.fromEntries(Object.entries({ ...pkg[field], ...extra[field] }));
}

/** Copies the native sign-in module on its own: its package.json only feeds the app's. */
function addNativeAuth(pkg) {
  cpSync(join(ADDONS_DIR, 'accounts', 'native', 'src'), join(ROOT, 'src'), { recursive: true });
  Object.assign(pkg.dependencies, JSON.parse(readAddon('accounts/native/package.json')).dependencies);
}

/** Makes the taskbar pop-up introduce the new app. */
function writeTrayMessage(title) {
  // A `<` could end the component's script early.
  const message = JSON.stringify(`This is ${title}.`).replace(/</g, '\\u003c');
  write('src/Tray.svelte', read('src/Tray.svelte').replace(TRAY_MESSAGE, () => message));
}

/**
 * Adds everything the app needs and nothing else.
 * @param {{ name: string, description: string, hasAccounts: boolean, hasTray: boolean, title: string, platforms: string[], native: string[], environments: string[], values: Record<string, string> }} app
 */
export function writeApp(app) {
  const { name: _name, description: _description, version: _version, ...template } = JSON.parse(read('package.json'));
  const pkg = { name: app.name, description: app.description, version: '1.0.0', ...template };
  pkg.environments = app.environments;
  if (app.hasAccounts) {
    addAddon(pkg, 'accounts', app.values);
    fillFile('wrangler.jsonc', app.values);
  } else {
    write('wrangler.jsonc', read('wrangler.jsonc').replace(TEMPLATE_NAME, `"name": "${app.values.__APP_CFNAME__}"`));
  }

  if (app.native.length) {
    addAddon(pkg, 'desktop', app.values);
    if (app.hasAccounts) addNativeAuth(pkg);
    const values = { ...app.values, __APP_PRODUCT__: app.title.replace(NOT_IN_FILE_NAMES, '').trim() || app.name };
    ['src/tauri/tauri.conf.json', 'src/tauri/Cargo.toml'].forEach((path) => fillFile(path, values));
    const config = 'src/tauri/tauri.conf.json';
    if (!app.hasTray) write(config, read(config).replace(TRAY_SWITCH, ''));
    if (app.name !== TEMPLATE_PACKAGE) writeTrayMessage(app.title);
    const deploy = '.github/workflows/deploy.yml';
    write(deploy, `${read(deploy)}\n${readAddon('desktop/preview-job.yml')}`);
    const workflow = '.github/workflows/build-apps.yml';
    write(workflow, read(workflow)
      .replace('__PLATFORM_OPTIONS__', `[${['all', ...app.native].join(', ')}]`)
      .replace('__PLATFORMS__', app.native.join(' ')));
  }
  write('package.json', `${JSON.stringify(pkg, null, 2)}\n`);

  // The landing page gets its account button, and the app restores the session at launch.
  const button = app.hasAccounts ? '    <AccountButton />\n' : '';
  write('src/App.svelte', read('src/App.svelte')
    .replace(MARKER('account-button'), button)
    .replace('<script>\n', app.hasAccounts ? "<script>\n  import AccountButton from './lib/AccountButton.svelte';\n" : '<script>\n'));
  if (app.hasAccounts) {
    write('src/main.js', read('src/main.js')
      .replace("import { mount } from 'svelte'\n", "import { mount } from 'svelte'\nimport { session } from './lib/session.svelte.js'\n")
      .replace('\nexport default app', '\nif (app) session.restore()\n\nexport default app'));
  }
}

/** Points the page title, description and web manifest at the new app. */
export function writePageMeta({ title, description }) {
  const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  write('index.html', read('index.html')
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`)
    .replace(/(<meta name="description"\s+content=")[^"]*"/, (_match, start) => `${start}${escapeHtml(description)}"`));
  const manifest = JSON.parse(read('public/site.webmanifest'));
  write('public/site.webmanifest', `${JSON.stringify({ ...manifest, name: title, short_name: title }, null, 2)}\n`);
}

/**
 * Writes the app's README and its AGENTS.md: the Project section, the native rules and the chosen Git mode.
 * @param {any} app
 * @param {(text: string) => string} withGitMode Sets the Git mode block.
 */
export function writeDocs(app, withGitMode) {
  const stack = ['Vite', 'Svelte 5', 'Tailwind CSS v4', 'JavaScript with JSDoc', app.hasAccounts ? 'Clerk accounts, one Cloudflare Worker with D1' : 'Cloudflare Pages (static, no accounts or data)', ...(app.native.length ? ['Tauri 2'] : [])];
  const project = [
    '## Project',
    `- **Name**: ${app.title} (\`${app.name}\`)`,
    `- **What it is**: ${app.description}`,
    `- **Target platforms**: ${app.platforms.join(', ')}`,
    `- **Environments**: ${app.environments.join(', ')}, plus a preview for every branch (\`npm run cloud\`)`,
    `- **Main tech stack**: ${stack.join(', ')}. No ORM. No TypeScript.`,
    ...app.statements.map((statement) => `- ${statement}`),
    ...(app.dataUrl ? [`- **Data**: Loaded from ${app.dataUrl}. ${DATA_RULE}`] : []),
    `- ${TEMPLATE_CREDIT}`,
    '',
  ].join('\n');
  const native = app.native.length ? `${readAddon('desktop/agents-section.md').replace('__PLATFORMS__', app.native.join(', ')).trimEnd()}\n\n` : '';
  write('AGENTS.md', withGitMode(read('AGENTS.md').replace(MARKER('project'), () => project).replace(MARKER('desktop'), () => native)));

  const sections = [
    readAddon('app-readme.md'),
    ...(app.hasAccounts ? [readAddon('accounts/readme-section.md')] : []),
    readAddon('cloud-readme.md'),
    ...(app.native.length ? [readAddon('desktop/readme-section.md').replace('__PLATFORMS__', app.native.join(', '))] : []),
    ...(app.native.length && app.hasAccounts ? [readAddon('accounts/native/readme-section.md')] : []),
  ];
  write('README.md', `${sections.map((section) => fill(section, app.values).trim()).join('\n\n')}\n`);
}
