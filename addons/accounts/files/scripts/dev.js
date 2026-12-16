// `npm run dev`: the local database, the API and the app with one command. Extra arguments go to Vite.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const WRANGLER = join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const VITE = join(ROOT, 'node_modules/vite/bin/vite.js');
const HOST = '127.0.0.1';
const OPTIONS = /** @type {const} */ ({ cwd: ROOT, stdio: 'inherit' });

/** A port nothing else uses, so several apps and branches can run at once. */
function freePort() {
  return new Promise((resolve) => {
    const server = createServer().listen(0, HOST, () => {
      const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
      server.close(() => resolve(String(port)));
    });
  });
}

mkdirSync(join(ROOT, 'dist'), { recursive: true }); // Wrangler won't start without the folder it serves.
const migration = spawnSync(process.execPath, [WRANGLER, 'd1', 'migrations', 'apply', 'DB', '--local', '--env', 'dev'], OPTIONS);
if (migration.status !== 0) process.exit(migration.status ?? 1);

const apiPort = await freePort();
const children = [
  spawn(process.execPath, [WRANGLER, 'dev', '--env', 'dev', '--ip', HOST, '--port', apiPort, '--show-interactive-dev-session=false'], OPTIONS),
  spawn(process.execPath, [VITE, ...process.argv.slice(2)], { ...OPTIONS, env: { ...process.env, API_PORT: apiPort } }),
];
/** Either one stopping stops both. */
const stop = (code) => {
  children.forEach((child) => child.kill());
  process.exit(code ?? 0);
};
children.forEach((child) => child.on('exit', stop));
['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => stop(0)));
