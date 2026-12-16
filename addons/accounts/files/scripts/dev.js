// `npm run dev`: the local database, the API and the app with one command. Extra arguments go to Vite.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const WRANGLER = [join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), '--cwd', 'api'];
const VITE = join(ROOT, 'node_modules/vite/bin/vite.js');
const API_PORT = '8787'; // The proxy target in vite.config.js.
const OPTIONS = /** @type {const} */ ({ cwd: ROOT, stdio: 'inherit' });

mkdirSync(join(ROOT, 'dist'), { recursive: true }); // Wrangler won't start without the folder it serves.
const migration = spawnSync(process.execPath, [...WRANGLER, 'd1', 'migrations', 'apply', 'DB', '--local'], OPTIONS);
if (migration.status !== 0) process.exit(migration.status ?? 1);

const children = [
  spawn(process.execPath, [...WRANGLER, 'dev', '--ip', '127.0.0.1', '--port', API_PORT, '--show-interactive-dev-session=false'], OPTIONS),
  spawn(process.execPath, [VITE, ...process.argv.slice(2)], OPTIONS),
];
/** Either one stopping stops both. */
const stop = (code) => {
  children.forEach((child) => child.kill());
  process.exit(code ?? 0);
};
children.forEach((child) => child.on('exit', stop));
['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => stop(0)));
