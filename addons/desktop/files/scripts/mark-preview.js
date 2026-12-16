// Turns this checkout into the preview copy of the app, before a branch is built for people to try. The preview has its
// own name, identifier and link scheme, so it installs next to the released app and never touches its data.
// GitHub Actions runs it (.github/actions/build-app). Don't commit what it changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CONFIG_PATH = join(import.meta.dirname, '..', 'src', 'tauri', 'tauri.conf.json');
const NAME_SUFFIX = ' Preview';
const IDENTIFIER_SUFFIX = '.preview';
const BUILD_COMMAND = 'npm run build -- --mode development';

const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
config.productName += NAME_SUFFIX;
config.identifier += IDENTIFIER_SUFFIX;
config.build.beforeBuildCommand = BUILD_COMMAND;
config.app.windows[0].title += process.argv[2] ? ` (${process.argv[2]})` : NAME_SUFFIX;
if (config.app.trayIcon) config.app.trayIcon.tooltip += NAME_SUFFIX;
const links = config.plugins['deep-link'];
links.desktop.schemes = [config.identifier];
links.mobile[0].scheme = [config.identifier];
writeFileSync(CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`);
console.log(`Building ${config.productName} (${config.identifier}).`);
