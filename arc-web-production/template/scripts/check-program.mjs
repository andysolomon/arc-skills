#!/usr/bin/env node
// Checks the program's shape: the rules the compiler can't see. Part of `npm run check`.
//
//   node scripts/check-program.mjs [<src dir> [<test dir>]]
//
// - model.ts and main.ts are pure: no clock, randomness, timer, network, storage or DOM.
//   Each of those is a Command, so the Model replays from its Message log and the tests
//   run in Node. Only entry.ts touches `document`.
// - Messages are past-tense facts (ChangedDraft, SucceededSaveNote).
// - commands.ts uses relative URLs, and builds its HttpClient inside `execute`: one built at
//   module level makes the Command's requirement `unknown`, and the error points at `update`.
// - Every Command is named in a test. Story never runs a Command's body, so nothing else does.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('..', import.meta.url));
const src = resolve(process.argv[2] ?? join(app, 'src'));
const test = resolve(process.argv[3] ?? join(app, 'test'));
const problems = [];

/** The source with comments and string contents blanked, same length, so offsets still give lines. */
const code = (file, keepStrings = false) => readFileSync(file, 'utf8').replace(
  /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
  (m) => (keepStrings && !m.startsWith('/') ? m : m.replace(/[^\n]/g, ' ')),
);
const report = (file, text, re, why) => {
  for (const m of text.matchAll(re)) problems.push(`src/${file}:${text.slice(0, m.index).split('\n').length}: ${m[0].trim()} ${why}`);
};

const IMPURE = /\b(?:Date\.now\(|new Date\(|Math\.random\(|performance\.now\(|crypto\.|fetch\(|setTimeout\(|setInterval\(|localStorage\b|sessionStorage\b|document\.|window\.)/g;
for (const file of ['model.ts', 'main.ts']) {
  if (existsSync(join(src, file))) report(file, code(join(src, file)), IMPURE, 'is a side effect: make it a Command in commands.ts');
}

// The keys of defineMessageUnion({ ... }), at the first brace level.
const PAST = /^(?:[A-Z][a-z]*ed|Began|Chose|Drew|Fell|Found|Got|Held|Hid|Kept|Left|Lost|Made|Put|Ran|Read|Sent|Set|Shown|Spun|Took|Undid|Won)(?=[A-Z]|$)/;
if (existsSync(join(src, 'model.ts'))) {
  const text = code(join(src, 'model.ts'));
  for (const m of text.matchAll(/defineMessageUnion\(\s*\{/g)) {
    let depth = 1;
    const start = m.index + m[0].length;
    for (let i = start; i < text.length && depth > 0; i++) {
      if (depth === 1) {
        const key = /^([A-Za-z_]\w*)\s*:/.exec(text.slice(i));
        if (key && /[\s{,]/.test(text[i - 1])) {
          if (!PAST.test(key[1])) problems.push(`src/model.ts:${text.slice(0, i).split('\n').length}: Message ${key[1]}: name it as a past-tense fact, such as ClickedRetry`);
          i += key[0].length - 1;
          continue;
        }
      }
      if ('{(['.includes(text[i])) depth++; else if ('})]'.includes(text[i])) depth--;
    }
  }
}

if (existsSync(join(src, 'commands.ts'))) {
  const file = join(src, 'commands.ts');
  report('commands.ts', code(file, true), /["'`]https?:\/\/[^"'`]*/g, ': use a relative URL, so the app talks to whatever served it');
  report('commands.ts', code(file), /^(?:export )?const \w+ = HttpClient\.\w+/gm, ': build the client inside `execute`, or the Command loses its type');
  const tests = existsSync(test) ? readdirSync(test).filter((f) => /\.(?:ts|mjs)$/.test(f)).map((f) => code(join(test, f))).join('\n') : '';
  for (const [, name] of code(file).matchAll(/^export const (\w+) = Command\.define\(/gm)) {
    if (!new RegExp(`\\b${name}\\b`).test(tests)) problems.push(`src/commands.ts: no test names the Command ${name}`);
  }
}

if (problems.length) { console.log('FAIL program shape'); for (const p of problems) console.log(`  ${p}`); process.exit(1); }
console.log('ok  program: pure model and view, past-tense Messages, every Command in a test');
