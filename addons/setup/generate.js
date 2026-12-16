// Writes an app's files from a saved template.json, with no questions, installing or Git. Template updates use it to
// see what one version of the template would have made (scripts/template.js).
import { readFileSync } from 'node:fs';
import { writeFiles } from './files.js';

const { app } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
writeFiles(app);
