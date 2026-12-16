// Questions for start.js: text, yes/no, pick one, and a checkbox list. Node built-ins only.
// In a terminal they are interactive. Piped input (`node start.js < answers.txt`) answers them one line each, in order.
import { createInterface, emitKeypressEvents } from 'node:readline';

export const COLOR = { cyan: '\x1b[36m', green: '\x1b[32m', yellow: '\x1b[33m', dim: '\x1b[2m', reset: '\x1b[0m' };
const ANSI = { up: (lines) => `\x1b[${lines}A`, clearLine: '\x1b[2K', hideCursor: '\x1b[?25l', showCursor: '\x1b[?25h' };
const EXIT_CODE_INTERRUPTED = 130;

// A terminal gets one short-lived readline per question, which frees stdin for the checkbox list in between.
// Piped input is read ahead into a queue by one long-lived readline instead.
export const IS_TERMINAL = Boolean(process.stdin.isTTY && process.stdout.isTTY);
const pendingLines = [];
const waiting = [];
let inputClosed = false;
const pipedInput = IS_TERMINAL ? null : createInterface({ input: process.stdin });
pipedInput?.on('line', (line) => (waiting.length ? waiting.shift()(line) : pendingLines.push(line)));
pipedInput?.on('close', () => {
  inputClosed = true;
  waiting.splice(0).forEach((resolve) => resolve(''));
});

/** Stops reading piped input, so the process can exit. */
export function closePrompts() {
  pipedInput?.close();
}

/** Reads one line from the terminal, exiting cleanly on Ctrl+C. */
function readTerminalLine() {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  prompt.on('SIGINT', () => process.exit(EXIT_CODE_INTERRUPTED));
  return new Promise((resolve) => prompt.once('line', (line) => {
    prompt.close();
    resolve(line);
  }));
}

/**
 * Asks one question and resolves with the trimmed answer, or `fallback` when it is left blank.
 * @param {string} question
 * @param {string} [fallback]
 */
export async function ask(question, fallback = '') {
  process.stdout.write(`${question}${fallback ? ` ${COLOR.dim}(${fallback})${COLOR.reset}` : ''}: `);
  if (IS_TERMINAL) return (await readTerminalLine()).trim() || fallback;
  const line = pendingLines.length ? pendingLines.shift() : inputClosed ? '' : await new Promise((resolve) => waiting.push(resolve));
  console.log(line);
  return line.trim() || fallback;
}

/**
 * Yes/no question.
 * @param {string} question
 * @param {boolean} fallback Answer used when left blank.
 */
export async function confirm(question, fallback) {
  const answer = await ask(`${question} [${fallback ? 'Y/n' : 'y/N'}]`);
  return answer ? /^y/i.test(answer) : fallback;
}

/**
 * Pick one of a numbered list; the first option is the default.
 * @template T
 * @param {string} title
 * @param {T[]} options
 * @param {(option: T) => string} describe
 * @returns {Promise<T>}
 */
export async function choose(title, options, describe) {
  console.log(`\n${COLOR.yellow}${title}${COLOR.reset}`);
  options.forEach((option, index) => console.log(`  ${index + 1}. ${describe(option)}`));
  return options[Number(await ask('Pick one', '1')) - 1] ?? options[0];
}

/**
 * Checkbox list: up/down (or j/k) moves, space toggles, `a` or the "all" row toggles everything, enter confirms.
 * Piped input gives comma-separated numbers instead; the last number means all.
 * @param {string} title
 * @param {{ label: string, value: string }[]} choices
 * @param {string[]} initial Values checked at the start.
 * @returns {Promise<string[]>} Checked values, in list order.
 */
export async function checkMany(title, choices, initial) {
  console.log(`\n${COLOR.yellow}${title}${COLOR.reset}`);
  if (IS_TERMINAL) return checkInTerminal(choices, initial);
  [...choices, { label: 'all' }].forEach((choice, index) => console.log(`  ${index + 1}. ${choice.label}`));
  const picked = (await ask('Numbers, comma separated', '1')).split(',').map((value) => Number(value.trim()) - 1);
  return choices.filter((_choice, index) => picked.includes(index) || picked.includes(choices.length)).map((choice) => choice.value);
}

function checkInTerminal(choices, initial) {
  const all = { label: 'all', value: '' };
  const options = [...choices, all];
  const checked = new Set(initial);
  let cursor = 0;
  let hint = '';
  let drawn = 0;
  const allChecked = () => choices.every((choice) => checked.has(choice.value));
  const toggleAll = () => {
    const next = !allChecked();
    choices.forEach((choice) => (next ? checked.add(choice.value) : checked.delete(choice.value)));
  };
  const render = () => {
    const lines = options.map((option, index) => {
      const isChecked = option === all ? allChecked() : checked.has(option.value);
      const pointer = index === cursor ? `${COLOR.cyan}>${COLOR.reset}` : ' ';
      const box = isChecked ? `${COLOR.green}[x]${COLOR.reset}` : '[ ]';
      return `${pointer} ${box} ${option.label}`;
    });
    lines.push(`${COLOR.dim}${hint || 'up/down move, space toggle, a all, enter confirm'}${COLOR.reset}`);
    process.stdout.write((drawn ? ANSI.up(drawn) : '') + lines.map((line) => `${ANSI.clearLine}${line}\n`).join(''));
    drawn = lines.length;
  };

  return new Promise((resolve) => {
    const finish = () => {
      process.stdin.off('keypress', onKey);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write(ANSI.showCursor);
      resolve(choices.filter((choice) => checked.has(choice.value)).map((choice) => choice.value));
    };
    /** @param {string} _text @param {{ name?: string, ctrl?: boolean }} key */
    const onKey = (_text, key = {}) => {
      if (key.ctrl && key.name === 'c') {
        process.stdout.write(ANSI.showCursor);
        process.exit(EXIT_CODE_INTERRUPTED);
      }
      hint = '';
      if (key.name === 'up' || key.name === 'k') cursor = (cursor - 1 + options.length) % options.length;
      if (key.name === 'down' || key.name === 'j') cursor = (cursor + 1) % options.length;
      if (key.name === 'a') toggleAll();
      if (key.name === 'space') {
        const option = options[cursor];
        if (option === all) toggleAll();
        else if (!checked.delete(option.value)) checked.add(option.value);
      }
      if (key.name === 'return' || key.name === 'enter') {
        if (checked.size) return finish();
        hint = `${COLOR.yellow}Check at least one.${COLOR.reset}`;
      }
      render();
    };
    emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('keypress', onKey);
    process.stdout.write(ANSI.hideCursor);
    render();
  });
}
