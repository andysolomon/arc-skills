#!/usr/bin/env node
// Runs the cases of an eval, one at a time, each in its own sandbox. Finished runs are kept, so
// the same command carries on where it stopped.
//
//   node run.mjs <eval> --budget <usd> [--times 1] [--case <c>] [--side <s>] [--timeout <minutes>]
//   node run.mjs <eval> --recheck      grades the runs already there again, after a change to a check
//
//   <eval>/needs                    what every sandbox needs from this machine (optional)
//   <eval>/sides/<side>/run.sh      the way on trial: does $PROMPT in the current folder, log on stdout
//   <eval>/sides/<side>/model       the exact model id, given to run.sh as $MODEL
//   <eval>/sides/<side>/needs       what this side needs from this machine
//   <eval>/sides/<side>/files/      laid over the case's files, such as a skill or an AGENTS.md
//   <eval>/sides/<side>/base.jsonl  the log of the session it resumes (references/logs.md)
//   <eval>/cases/<case>/prompt.md   the request
//   <eval>/cases/<case>/files/      the folder the work starts from
//   <eval>/cases/<case>/check.sh    exit 0 is a pass. Starts in a copy of what the run left, without the
//                                   side's own files or .git. Sees $CASE, $REPLY, $LOG and $DIFF. No network
//   <eval>/cases/<case>/judge.md    what to ask the judge once the check passes (optional)
//   <eval>/judge/{run.sh,model,needs}   the judge, shaped like a side
//
// Lines of a `needs` file. A sandbox sees the system read-only, and nothing of the home folder but these:
//   ro <path> [<path in the sandbox>]     rw <path> [<path in the sandbox>]     env NAME[=value]
//
// The sandbox is bubblewrap, which is Linux only. --no-sandbox runs without one, for a machine or
// container you can throw away. --allow-tmpfs keeps runs in memory.
// Stops at the first run that breaks, and before a run once the budget is spent (exit 3).
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, rmdirSync, statfsSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { loadPrices, readLog, readRuns, sideModel, spent } from './tally.mjs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i >= 0) args.splice(i, 1); return i >= 0; };
const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const die = (why, code = 2) => { console.error(why); process.exit(code); };
const boxed = !flag('--no-sandbox'), memory = flag('--allow-tmpfs'), recheck = flag('--recheck');
const [budget, times, minutes] = [option('--budget'), option('--times') ?? 1, option('--timeout') ?? 20].map(Number);
const only = { cases: option('--case'), sides: option('--side') };
if (args.length !== 1 || !(budget > 0 || recheck) || !Number.isInteger(times) || times < 1 || !(minutes > 0)) die('usage: node run.mjs <eval> --budget <usd> [--times n] [--case c] [--side s] [--timeout minutes] [--no-sandbox] [--allow-tmpfs]\n       node run.mjs <eval> --recheck');
if (!existsSync(args[0])) die(`${args[0]} doesn't exist`);
const root = realpathSync(args[0]), home = homedir(), prices = loadPrices();
if (boxed && spawnSync('bwrap', ['--ro-bind', '/', '/', '--unshare-pid', '--dev', '/dev', '--proc', '/proc', 'true']).status !== 0) die('no working bubblewrap (bwrap) here. Run this on Linux with bubblewrap installed, or pass --no-sandbox on a machine you can throw away.');
if (!memory && statfsSync(root).type === 0x01021994) die(`${root} is in memory (tmpfs), and copies of large folders fill it. Move the eval to a disk, such as ~/.cache.`);

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
const list = (kind) => {
  const names = existsSync(join(root, kind)) ? readdirSync(join(root, kind), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : [];
  for (const n of names) if (!/^[\w.-]+$/.test(n)) die(`${kind}/${n}: use only letters, digits, dots and dashes in a name`);
  const want = only[kind];
  if (!names.length || (want && !names.includes(want))) die(`no ${kind}/${want ?? ''} in ${root}`);
  return want ? [want] : names;
};
const need = (file) => read(file) ?? die(`${relative(root, file)} is missing`);

function needs(...folders) {
  const mounts = [], env = {};
  for (const folder of folders) for (const line of (read(join(folder, 'needs')) ?? '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))) {
    const [how, what, to] = line.split(/\s+/), full = (p) => (/^~(\/|$)/.test(p) ? join(home, p.slice(1)) : resolve(folder, p));
    if (how === 'env' && what) {
      const [, name, , value] = what.match(/^([^=]+)(=(.*))?$/);
      const got = value === undefined ? process.env[name] : value.replace(/^~(?=\/|$)/, home);
      if (got === undefined) die(`${join(folder, 'needs')}: ${name} is not set`);
      env[name] = got;
    } else if (['ro', 'rw'].includes(how) && what) {
      if (!existsSync(full(what))) die(`${join(folder, 'needs')}: ${what} doesn't exist`);
      if (!boxed && to) die(`${join(folder, 'needs')}: "${line}" puts a file somewhere else, which takes a sandbox`);
      mounts.push(how === 'ro' ? '--ro-bind' : '--bind', full(what), full(to ?? what));
    } else die(`${join(folder, 'needs')}: can't read "${line}"`);
  }
  return { mounts, env };
}

const system = ['--unshare-pid', '--unshare-ipc', '--new-session', '--die-with-parent', '--clearenv', '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/run',
  ...['/run/systemd/resolve', '/run/NetworkManager/resolv.conf', '/run/current-system'].flatMap((p) => ['--ro-bind-try', p, p])];

/** Runs a script with bash in `work`. In the sandbox the folder is ~/work, whatever its real name says. */
function box(script, { work, scratch, from = { mounts: [], env: {} }, env = {}, see = [], net = true, out, err }) {
  for (const d of ['home', 'tmp']) mkdirSync(join(scratch, d), { recursive: true });
  const inside = boxed ? join(home, 'work') : work;
  const all = { HOME: home, PATH: process.env.PATH, USER: userInfo().username, LANG: 'C.UTF-8', TERM: 'dumb', ...from.env, ...env };
  const command = ['bash', '-c', script];
  const [cmd, ...rest] = !boxed ? command : ['bwrap', ...system, ...(net ? [] : ['--unshare-net']), '--bind', join(scratch, 'tmp'), '/tmp', '--bind', join(scratch, 'home'), home,
    ...(relative(home, root).startsWith('..') ? ['--tmpfs', root] : []), ...from.mounts, ...see.flatMap((p) => ['--ro-bind', p, p]), '--bind', work, inside, '--chdir', inside,
    ...Object.entries(all).flatMap(([k, v]) => ['--setenv', k, v]), ...command];
  if (!boxed) all.TMPDIR = join(scratch, 'tmp');
  const files = [openSync(out, 'w'), openSync(err, 'w')], began = Date.now();
  return new Promise((done) => {
    let late = false;
    const p = spawn(cmd, rest, { cwd: work, env: boxed ? process.env : all, stdio: ['ignore', ...files], detached: true });
    const kill = () => { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* already gone */ } };
    const stop = () => { kill(); process.exit(130); };
    const timer = setTimeout(() => { late = true; kill(); }, minutes * 60_000);
    for (const s of ['SIGINT', 'SIGTERM']) process.once(s, stop);
    const end = (exit) => {
      const seconds = (Date.now() - began) / 1000;
      clearTimeout(timer); kill(); files.forEach(closeSync);
      for (const s of ['SIGINT', 'SIGTERM']) process.removeListener(s, stop);
      spawnSync('chmod', ['-R', 'u+w', scratch]); // some package caches are read-only
      rmSync(scratch, { recursive: true, force: true });
      done({ exit, late, seconds });
    };
    p.on('error', () => end(127)); p.on('exit', (code) => end(code ?? 137));
  });
}

const git = (work, ...a) => spawnSync('git', ['-c', 'user.name=dev', '-c', 'user.email=dev@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: work, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });

/** Copies a folder. A link that stays inside it is kept, and any other is followed, so an installed skill is copied whole. (cpSync's `dereference` skips links below the top on Node 24.) */
function copy(from, to, top = from) {
  if (lstatSync(from).isSymbolicLink()) {
    const target = readlinkSync(from);
    if (!isAbsolute(target) && !relative(top, resolve(dirname(from), target)).startsWith('..')) { if (!existsSync(to)) symlinkSync(target, to); return; }
  }
  if (!statSync(from).isDirectory()) return copyFileSync(from, to);
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) copy(join(from, name), join(to, name), top);
}
/** The case's files, with the side's over them. */
function lay(work, ...folders) {
  mkdirSync(work, { recursive: true });
  for (const f of folders) if (existsSync(f)) copy(realpathSync(f), work);
}
/** Takes the side's own files out again, unless the run changed them: they are large, and they tell a judge which side it is. */
function lift(work, files, under) {
  if (!existsSync(files)) return;
  for (const name of readdirSync(files)) {
    const [mine, theirs, first] = [files, work, under].map((d) => join(d, name));
    const now = lstatSync(theirs, { throwIfNoEntry: false });
    if (!now) continue;
    if (now.isSymbolicLink()) { if (lstatSync(mine).isSymbolicLink() && readlinkSync(mine) === readlinkSync(theirs)) rmSync(theirs); continue; }
    if (statSync(mine).isDirectory()) { if (statSync(theirs).isDirectory()) { lift(theirs, mine, first); if (!readdirSync(theirs).length) rmdirSync(theirs); } }
    else if (statSync(theirs).isFile() && readFileSync(mine).equals(readFileSync(theirs))) { rmSync(theirs); if (existsSync(first)) copyFileSync(first, theirs); }
  }
}

/** Runs the check on a copy, so that what the run left stays as evidence. */
async function check(c, at) {
  const work = join(at, 'copy'), see = { CASE: join(root, 'cases', c), REPLY: join(at, 'reply.txt'), LOG: join(at, 'log.jsonl'), DIFF: join(at, 'changes.diff') };
  rmSync(work, { recursive: true, force: true }); cpSync(join(at, 'work'), work, { recursive: true, verbatimSymlinks: true });
  const got = await box(need(join(root, 'cases', c, 'check.sh')), { work, scratch: join(at, 'scratch'), from: needs(root), net: false, see: Object.values(see), env: see, out: join(at, 'check.log'), err: join(at, 'check.err') });
  rmSync(work, { recursive: true, force: true });
  const said = (read(join(at, 'check.log')) + read(join(at, 'check.err'))).trim().slice(-300);
  return { pass: got.exit === 0, said, lost: got.late || [126, 127].includes(got.exit) ? `check.sh did not run (exit ${got.exit}): ${said}` : null };
}

/** A check that passes before any work was done can't tell a good run from none. */
async function proveCheck(c) {
  const at = join(root, `.proof-${c}`);
  rmSync(at, { recursive: true, force: true }); lay(join(at, 'work'), join(root, 'cases', c, 'files'));
  for (const f of ['reply.txt', 'log.jsonl', 'changes.diff']) writeFileSync(join(at, f), '');
  const got = await check(c, at);
  rmSync(at, { recursive: true, force: true });
  if (got.lost) die(`cases/${c}/${got.lost}`);
  if (got.pass) die(`cases/${c}/check.sh passes on the untouched files with an empty reply. Make it look for what the work should produce.`);
}

async function one(c, side, n) {
  const at = join(root, 'runs', c, side, String(n)), work = join(at, 'work'), dir = join(root, 'sides', side), scratch = join(at, 'scratch');
  const model = sideModel(dir), prompt = need(join(root, 'cases', c, 'prompt.md')).trim(), script = need(join(dir, 'run.sh')), from = needs(root, dir), log = join(at, 'log.jsonl');
  lay(work, join(root, 'cases', c, 'files'), join(dir, 'files'));
  git(work, 'init', '-q', '-b', 'main', '.'); git(work, 'add', '-A'); git(work, 'commit', '-q', '--allow-empty', '-m', 'start');
  const start = git(work, 'rev-parse', 'HEAD').stdout?.trim(), started = new Date().toISOString();
  const ran = await box(script, { work, scratch, from, env: { PROMPT: prompt, ...(model ? { MODEL: model } : {}) }, out: log, err: join(at, 'stderr.log') });
  const got = readLog(read(log), { asked: model, base: read(join(dir, 'base.jsonl')), prices });
  writeFileSync(join(at, 'reply.txt'), got.reply); writeFileSync(join(at, 'changes.diff'), '');
  // The run may have changed the repo's git settings, so git runs in the sandbox too.
  if (start) await box(`git add -A && git diff --cached ${start}`, { work, scratch, net: false, out: join(at, 'changes.diff'), err: '/dev/null' });
  lift(work, join(dir, 'files'), join(root, 'cases', c, 'files')); rmSync(join(work, '.git'), { recursive: true, force: true });
  const lost = got.error ?? (ran.exit ? `run.sh exited ${ran.exit}: ${read(join(at, 'stderr.log')).trim().slice(-300)}` : null);
  return grade(at, { case: c, side, n, model, started, seconds: ran.seconds, exit: ran.exit, sandbox: boxed, late: ran.late, lost: ran.late ? null : lost });
}

/** Decides one run from what it left, and writes run.json. */
async function grade(at, facts) {
  const c = facts.case, say = (result, why) => { const all = { ...facts, result, why }; writeFileSync(join(at, 'run.json'), JSON.stringify(all, null, 2)); return all; };
  if (facts.late) return say('fail', `it was not done after ${Math.round(facts.seconds)} seconds`);
  if (facts.lost) return say('broken', facts.lost);
  const checked = await check(c, at), ask = read(join(root, 'cases', c, 'judge.md')), log = join(at, 'judge.jsonl');
  if (checked.lost) return say('broken', checked.lost);
  if (!checked.pass || !ask) return say(checked.pass ? 'pass' : 'fail', checked.pass ? undefined : checked.said);

  const jdir = join(root, 'judge'), bench = join(at, 'copy');
  if (!existsSync(log)) {
    facts.judgeModel = sideModel(jdir);
    cpSync(join(at, 'work'), join(bench, 'work'), { recursive: true, verbatimSymlinks: true }); cpSync(join(at, 'reply.txt'), join(bench, 'reply.txt'));
    await box(need(join(jdir, 'run.sh')), {
      work: bench, scratch: join(at, 'scratch'), from: needs(root, jdir), out: log, err: join(at, 'judge.err'),
      env: { PROMPT: `Judge a piece of work. The request was:\n\n${need(join(root, 'cases', c, 'prompt.md')).trim()}\n\nThe files it left are in work/, and its reply is in reply.txt. Change nothing. ${ask.trim()}\n\nGive your reason in one or two sentences. Then end with a line that says only PASS or FAIL.`, ...(facts.judgeModel ? { MODEL: facts.judgeModel } : {}) },
    });
    rmSync(bench, { recursive: true, force: true });
  }
  const judged = readLog(read(log), { asked: facts.judgeModel, prices }), verdict = judged.reply.match(/^\W*(PASS|FAIL)\W*$/gm)?.at(-1);
  if (judged.error || !verdict) return say('broken', `the judge gave no verdict: ${judged.error ?? judged.reply.slice(-200)}`);
  return say(verdict.includes('PASS') ? 'pass' : 'fail', `judge: ${judged.reply.trim()}`);
}

const line = (r) => console.log(`${r.result.toUpperCase()} ${r.case} ${r.side} ${r.n}${r.why ? `: ${r.why.replace(/\s+/g, ' ').slice(0, 300)}` : ''}`);
const cases = list('cases'), sides = list('sides'), queue = [];
for (let n = 1; n <= times; n++) for (const c of cases) for (let i = 0; i < sides.length; i++) queue.push([c, sides[(i + n - 1) % sides.length], n]); // sides take turns to go first
const before = readRuns(root, prices);
if (recheck) {
  for (const c of cases) await proveCheck(c);
  for (const r of before.filter((r) => r.started && cases.includes(r.case) && sides.includes(r.side))) line(await grade(r.at, JSON.parse(read(join(r.at, 'run.json')))));
  process.exit(0);
}
for (const r of before) if (r.result === 'broken') die(`${r.at} is broken: ${r.why}. Fix the cause and delete that folder first, or use --recheck when the check was at fault.`, 1);
const todo = queue.filter(([c, side, n]) => !before.some((r) => r.case === c && r.side === side && r.n === n));
for (const side of sides) { need(join(root, 'sides', side, 'run.sh')); needs(root, join(root, 'sides', side)); }
for (const c of cases) if (existsSync(join(root, 'cases', c, 'judge.md'))) { need(join(root, 'judge', 'run.sh')); needs(root, join(root, 'judge')); }
console.log(`${todo.length} runs to do, ${queue.length - todo.length} already there, budget $${budget}${boxed ? '' : ', NO SANDBOX'}`);
for (const c of new Set(todo.map(([c]) => c))) await proveCheck(c);
for (const [c, side, n] of todo) {
  const so = spent(readRuns(root, prices));
  if (so.usd >= budget) die(`STOP $${so.usd.toFixed(2)} of $${budget} is spent. Ask before you raise the budget.`, 3);
  const r = await one(c, side, n);
  line(r);
  if (r.result === 'broken') die(`STOP that run says nothing about either side. Fix the cause, delete ${join(root, 'runs', c, side, String(n))} and run this again.`, 1);
}
const so = spent(readRuns(root, prices));
console.log(`spent $${so.usd.toFixed(2)} of $${budget}${so.unknown ? `, and ${so.unknown} runs whose cost is unknown and not in that` : ''}`);
if (so.usd > budget) console.log('OVER the budget: say so in the report.');
