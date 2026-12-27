// Tests run.mjs and tally.mjs with saved logs. No model, no network. The sandbox tests need bubblewrap.
//   node --test arc-eval/tests/eval.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPrices, price, readLog, readRuns, table } from '../scripts/tally.mjs';

const here = dirname(fileURLToPath(import.meta.url)), scripts = join(here, '..', 'scripts'), prices = loadPrices();
const log = (name) => readFileSync(join(here, 'logs', name), 'utf8');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9 * Math.max(1, b), `${a} is not ${b}`);
const boxed = !process.env.NO_BWRAP && spawnSync('bwrap', ['--ro-bind', '/', '/', '--unshare-pid', '--dev', '/dev', '--proc', '/proc', 'true']).status === 0;
const need = { skip: boxed ? false : 'no working bubblewrap here' };

function make(t, files) {
  const at = mkdtempSync(join(tmpdir(), 'arc-eval-')); t.after(() => rmSync(at, { recursive: true, force: true }));
  for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(at, f)), { recursive: true }); writeFileSync(join(at, f), body); }
  return at;
}
const run = (at, ...more) => { const r = spawnSync('node', [join(scripts, 'run.mjs'), at, '--allow-tmpfs', ...(boxed ? [] : ['--no-sandbox']), ...more], { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const says = (name) => `cat <<'LOG'\n${log(name)}\nLOG\n`;
// Side `good` writes the answer, `bad` writes a wrong one. Both print a real saved log.
const base = () => ({
  'sides/good/run.sh': `echo "$PROMPT with $MODEL" > answer.txt\n${says('claude-code.jsonl')}`, 'sides/good/model': 'claude-haiku-5-5\n', 'sides/good/files/.agent/rule.md': 'be good\n', 'sides/good/files/AGENTS.md': 'the rule on trial\n',
  'sides/bad/run.sh': `echo no > answer.txt\n${says('pi.jsonl')}`, 'sides/bad/model': 'gpt-6-luna\n',
  'cases/greet/prompt.md': 'say hello\n', 'cases/greet/files/start.txt': 'start\n', 'cases/greet/files/AGENTS.md': 'the usual rules\n', 'cases/greet/check.sh': 'grep -q "say hello with claude-haiku-5-5" answer.txt && test -s "$REPLY" && test -s "$LOG" && test -f "$CASE/prompt.md" && grep -q "^+say hello" "$DIFF"\n',
});

test('Claude Code: tokens by model, and our price is the list price the tool reports', () => {
  const text = log('claude-code.jsonl'), r = readLog(text, { prices }), result = JSON.parse(text.trim().split('\n').at(-1));
  assert.equal(r.tool, 'claude-code'); assert.equal(r.error, null); assert.equal(r.reply, 'hello-42');
  assert.deepEqual(r.uses.map((u) => [u.model, u.input, u.output, u.cacheRead, u.cacheWrite, u.cacheWriteLong]), [['claude-haiku-5-5', 1216, 99, 35143, 0, 35257]]);
  near(r.usd, result.total_cost_usd);
});
test('Claude Code: a resumed session costs only what it added', () => {
  near(readLog(log('claude-code-resumed.jsonl'), { prices }).usd, 0.00042187);
  // An older log has only the total of the whole session, so the base is taken off.
  const old = (name) => log(name).replaceAll('"model_usage_since_last_result"', '"unused"');
  near(readLog(old('claude-code-resumed.jsonl'), { prices }).usd, 0.00218858);
  near(readLog(old('claude-code-resumed.jsonl'), { base: old('claude-code-base.jsonl'), prices }).usd, 0.00042187);
});
test('Codex: cached and written tokens come out of the input, and the model is the one asked for', () => {
  const r = readLog(log('codex.jsonl'), { asked: 'gpt-6-luna', prices }), u = JSON.parse(log('codex.jsonl').split('\n').find((l) => l.includes('turn.completed'))).usage;
  assert.equal(r.tool, 'codex'); assert.ok(r.reply); assert.equal(r.uses[0].model, 'gpt-6-luna');
  assert.equal(r.uses[0].input + r.uses[0].cacheRead + r.uses[0].cacheWrite, u.input_tokens);
  near(r.usd, (r.uses[0].input * 0.1 + r.uses[0].cacheWrite * 0.125 + r.uses[0].cacheRead * 0.01 + r.uses[0].output * 0.5) / 1e6);
  assert.match(readLog(log('codex.jsonl'), { prices }).why, /names no model/);
  // A forked session reports the whole thread: 45,828 tokens in, of which the first session had 29,428.
  const forked = readLog(log('codex-resumed.jsonl'), { asked: 'gpt-6-luna', base: log('codex.jsonl'), prices }).uses[0];
  assert.equal(forked.input + forked.cacheRead, 45828 - 29428); assert.equal(forked.output, 5);
});
test('Pi: tokens add up over the messages, and our price is the one Pi works out', () => {
  const r = readLog(log('pi.jsonl'), { prices }), said = log('pi.jsonl').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.type === 'message_end');
  assert.equal(r.tool, 'pi'); assert.equal(r.uses[0].model, 'openai-codex/gpt-6-luna'); assert.equal(r.reply, 'hello-42');
  assert.equal(said.length, 2); near(r.usd, said.reduce((sum, e) => sum + e.message.usage.cost.total, 0));
});
test('a limit that was hit is an error, even when the tool exits 0', () => {
  assert.match(readLog(log('pi-limit.jsonl'), { prices }).error, /usage limit/);
  assert.match(readLog(log('codex-limit.jsonl'), { prices }).error, /usage limit/);
});
test('what nobody can price is unknown, never a guess', () => {
  const use = { model: 'claude-haiku-5-5', input: 1e6, output: 0, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0, maxPrompt: 50_000, listCost: null };
  assert.deepEqual(price(use, prices), { usd: 0.1, floor: false });
  assert.match(price({ ...use, model: 'new-model' }, prices).why, /no price for new-model/);
  assert.match(price({ ...use, maxPrompt: 150_000 }, prices).why, /over 100000 tokens/);
  assert.equal(price({ ...use, maxPrompt: 150_000, listCost: 0.5 }, prices).usd, 0.5);
  assert.deepEqual(price({ ...use, maxPrompt: null }, prices), { usd: 0.1, floor: true });
  assert.match(price({ ...use, model: 'glm-5.3', cacheWrite: 5 }, prices).why, /no cacheWrite price/);
  assert.deepEqual([readLog('plain words', { prices }).usd, readLog('plain words', { prices }).reply], [null, 'plain words']);
});

test('a run is checked, counted and cleaned up, and a second call has nothing left to do', (t) => {
  const at = make(t, base()), r = run(at, '--budget', '1', '--times', '2');
  assert.equal(r.code, 0, r.out); assert.match(r.out, /PASS greet good 1/); assert.match(r.out, /FAIL greet bad 2/);
  const runs = readRuns(at, prices), tab = table(runs);
  assert.equal(tab.bad, false); assert.deepEqual(tab.rows.map((x) => x[3]), ['0 of 2', '2 of 2']); assert.equal(tab.rows[0][5], 'none passed');
  const one = join(at, 'runs/greet/good/1');
  assert.deepEqual(readdirSync(join(one, 'work')).sort(), ['AGENTS.md', 'answer.txt', 'start.txt']); // no .git, and none of the side's own files
  assert.equal(readFileSync(join(one, 'work/AGENTS.md'), 'utf8'), 'the usual rules\n');
  assert.match(readFileSync(join(one, 'changes.diff'), 'utf8'), /\+say hello with claude-haiku-5-5/); assert.ok(!existsSync(join(one, 'scratch')));
  assert.match(run(at, '--budget', '1', '--times', '2').out, /0 runs to do, 4 already there/);
});
test('a tool that gave up breaks the run and stops the rest', (t) => {
  const at = make(t, { ...base(), 'sides/bad/run.sh': says('pi-limit.jsonl') }), r = run(at, '--budget', '1');
  assert.equal(r.code, 1); assert.match(r.out, /BROKEN greet bad 1.*usage limit/); assert.doesNotMatch(r.out, /greet good/);
  assert.equal(table(readRuns(at, prices)).bad, true); assert.match(run(at, '--budget', '1').out, /is broken/);
});
test('a check works on a copy, and can be changed and run again without the model', (t) => {
  const at = make(t, { ...base(), 'cases/greet/check.sh': 'grep -q nothing answer.txt; got=$?; echo spoiled > answer.txt; exit $got\n' });
  assert.match(run(at, '--budget', '1', '--side', 'good').out, /FAIL greet good/); assert.match(readFileSync(join(at, 'runs/greet/good/1/work/answer.txt'), 'utf8'), /say hello/);
  writeFileSync(join(at, 'cases/greet/check.sh'), base()['cases/greet/check.sh']);
  assert.match(run(at, '--recheck').out, /PASS greet good 1/); assert.equal(readRuns(at, prices)[0].result, 'pass');
});
test('a check that can not fail, or does not run, is refused before any run', (t) => {
  assert.match(run(make(t, { ...base(), 'cases/greet/check.sh': 'test -f start.txt\n' }), '--budget', '1').out, /passes on the untouched files/);
  assert.match(run(make(t, { ...base(), 'cases/greet/check.sh': 'no-such-tool\n' }), '--budget', '1').out, /did not run \(exit 127\)/);
});
test('it stops when the budget is spent, and needs one', (t) => {
  const at = make(t, base()), r = run(at, '--budget', '0.0001', '--times', '3');
  assert.equal(r.code, 3); assert.match(r.out, /STOP \$0.0\d of \$0.0001/); assert.match(run(at).out, /usage:/);
  const t2 = table(readRuns(at, prices)); assert.equal(t2.bad, false);
});
test('the judge decides after the check, and may not be on trial', (t) => {
  const verdict = (word) => says('claude-code.jsonl').replaceAll('hello-42', `It reads well.\\n${word}`);
  const files = { ...base(), 'cases/greet/judge.md': 'Is it kind?', 'judge/model': 'claude-haiku-5-5', 'judge/run.sh': `test -f work/answer.txt && test ! -e work/.agent && test -s reply.txt || exit 1\n${verdict('FAIL')}` };
  const at = make(t, files), r = run(at, '--budget', '1', '--side', 'good');
  assert.match(r.out, /FAIL greet good 1.*judge: It reads well/, r.out); assert.match(table(readRuns(at, prices)).notes.join('\n'), /WARN the judge claude-haiku-5-5 is also on trial/);
  assert.match(run(make(t, { ...files, 'judge/run.sh': says('claude-code.jsonl') }), '--budget', '1', '--side', 'good').out, /the judge gave no verdict/);
});
test('uneven sides are called out', (t) => {
  const at = make(t, base()); run(at, '--budget', '1'); run(at, '--budget', '1', '--times', '2', '--side', 'good');
  assert.match(table(readRuns(at, prices)).notes.join('\n'), /UNEVEN/);
});

test('the sandbox hides the home folder, the eval and the side, and shows what `needs` names', need, (t) => {
  const at = make(t, {
    ...base(), secret: 'x', 'sides/good/needs': `ro secret ~/.config/put-here\nenv ARC_EVAL_WORD=hi`, 'sides/good/secret': 'mounted\n',
    'sides/good/run.sh': `{ pwd; ls -A ~; cat ~/.config/put-here; echo "$ARC_EVAL_WORD"; ls ${'$'}ROOT 2>&1; ls /run; echo x 2>/dev/null > /etc/arc-eval-test || echo read-only; } > seen.txt\n${says('claude-code.jsonl')}`,
    'cases/greet/check.sh': 'test -s seen.txt\n',
  });
  writeFileSync(join(at, 'sides/good/run.sh'), readFileSync(join(at, 'sides/good/run.sh'), 'utf8').replace('$ROOT', at));
  const r = run(at, '--budget', '1', '--side', 'good'); assert.equal(r.code, 0, r.out);
  const seen = readFileSync(join(at, 'runs/greet/good/1/work/seen.txt'), 'utf8').split('\n');
  assert.equal(seen[0], join(homedir(), 'work')); assert.deepEqual(seen.slice(1, 5), ['.config', 'work', 'mounted', 'hi']);
  assert.ok(!seen.join(' ').includes('docker.sock')); assert.ok(seen.includes('read-only')); assert.ok(!seen.includes('cases'));
});
test('nothing a run starts outlives it, and a slow run fails', need, (t) => {
  const mark = `arc-eval-${process.pid}`;
  const at = make(t, { ...base(), 'sides/good/run.sh': `setsid nohup bash -c 'exec -a ${mark} sleep 300' >/dev/null 2>&1 &\nsleep 0.3\n${readFileSync(join(make(t, base()), 'sides/good/run.sh'), 'utf8')}` });
  assert.match(run(at, '--budget', '1', '--side', 'good').out, /PASS greet good/);
  assert.notEqual(spawnSync('pgrep', ['-x', '-f', `${mark} 300`]).status, 0);
  const slow = make(t, { ...base(), 'sides/good/run.sh': 'sleep 60\n' });
  assert.match(run(slow, '--budget', '1', '--side', 'good', '--timeout', '0.02').out, /FAIL greet good.*not done after 1 seconds/);
});
test('an installed skill that is a link is copied whole', (t) => {
  const at = make(t, { ...base(), 'elsewhere/SKILL.md': 'skill\n' }); mkdirSync(join(at, 'sides/good/files/.agent/skills'), { recursive: true });
  symlinkSync(join(at, 'elsewhere'), join(at, 'sides/good/files/.agent/skills/s')); symlinkSync('skills', join(at, 'sides/good/files/.agent/to-skills'));
  writeFileSync(join(at, 'sides/good/run.sh'), `test -L .agent/to-skills && cat .agent/to-skills/s/SKILL.md > got.txt\n${readFileSync(join(at, 'sides/good/run.sh'), 'utf8')}`);
  assert.match(run(at, '--budget', '1', '--side', 'good').out, /PASS/); assert.equal(readFileSync(join(at, 'runs/greet/good/1/work/got.txt'), 'utf8'), 'skill\n');
  assert.ok(!existsSync(join(at, 'runs/greet/good/1/work/.agent')));
});
