#!/usr/bin/env node
// Adds up what the runs of an eval used and cost, and how many passed. Offline.
//
//   node tally.mjs <eval>            a table for the runs that run.mjs left in <eval>/runs
//   node tally.mjs <eval> --json     the same, as JSON
//   node tally.mjs --log <file>...   tokens and cost of saved logs, from any of the tools below
//
// --prices <file> replaces the prices.json beside this script.
// Exit 1 when the table can't be trusted yet: a broken run, or sides with different run counts.
//
// An adapter below turns one tool's log into tokens. A log no adapter knows, or a model without
// a price, costs `unknown`. Nothing is guessed.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const lines = (text) => text.split('\n').flatMap((l) => { try { const j = JSON.parse(l); return j && typeof j === 'object' ? [j] : []; } catch { return []; } });
const add = (into, use) => {
  const had = into.find((u) => u.model === use.model);
  if (!had) { into.push({ ...use }); return into; }
  for (const k of ['input', 'output', 'cacheRead', 'cacheWrite', 'cacheWriteLong']) had[k] += use[k];
  had.maxPrompt = had.maxPrompt === null || use.maxPrompt === null ? null : Math.max(had.maxPrompt, use.maxPrompt);
  had.listCost = had.listCost === null || use.listCost === null ? null : had.listCost + use.listCost;
  return into;
};
const words = (content) => (Array.isArray(content) ? content : []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');

// Each adapter: knows(events) and read(events) -> { uses, reply, error, fromStart, more }
//   uses       one per model: input (not cached), output, cacheRead, cacheWrite, cacheWriteLong
//              maxPrompt is the largest prompt of one request, or null when the log doesn't say
//              listCost is the tool's own figure, only where the tool says it is the list price
//   error      why the tool gave up, even if it exited 0
//   fromStart  the tokens include the session this run resumed
//   more       tokens the log leaves out, in words
const ADAPTERS = {
  // claude -p … --output-format stream-json --verbose
  'claude-code': {
    knows: (ev) => ev.some((e) => e.type === 'result' && 'modelUsage' in e) || ev.some((e) => e.type === 'system' && e.subtype === 'init' && e.session_id),
    read(ev) {
      const results = ev.filter((e) => e.type === 'result'), last = results.at(-1), prompts = {};
      for (const { message: m } of ev.filter((e) => e.type === 'assistant' && e.message?.usage)) {
        const u = m.usage;
        prompts[m.model] = Math.max(prompts[m.model] ?? 0, u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0));
      }
      const since = results.length > 0 && results.every((r) => r.model_usage_since_last_result); // older logs have only the totals of the whole session
      const uses = [];
      for (const r of since ? results : results.slice(-1)) for (const [name, u] of Object.entries((since ? r.model_usage_since_last_result : r.modelUsage) ?? {})) {
        const model = u.canonicalModel ?? name.replace(/\[.*\]$/, ''), long = u.cacheCreationEphemeral1hInputTokens ?? 0;
        add(uses, { model, input: u.inputTokens, output: u.outputTokens, cacheRead: u.cacheReadInputTokens, cacheWrite: u.cacheCreationInputTokens - long, cacheWriteLong: long, maxPrompt: prompts[model] ?? null, listCost: u.costBasis === 'list' ? u.costUSD : null });
      }
      const error = !last ? 'the log has no result' : last.is_error ? String(last.result ?? last.errors?.join('; ') ?? last.subtype) : null;
      return { uses, reply: last?.result ?? '', error, fromStart: !since };
    },
  },
  // codex exec --json …            The log never names the model.
  codex: {
    knows: (ev) => ev.some((e) => e.type === 'thread.started'),
    read(ev) {
      const u = ev.filter((e) => e.type === 'turn.completed').at(-1)?.usage; // each one counts the whole thread
      const failed = ev.filter((e) => e.type === 'turn.failed').at(-1);
      const written = u?.cache_write_input_tokens ?? 0;
      return {
        uses: u ? [{ model: null, input: u.input_tokens - u.cached_input_tokens - written, output: u.output_tokens, cacheRead: u.cached_input_tokens, cacheWrite: written, cacheWriteLong: 0, maxPrompt: null, listCost: null }] : [],
        reply: ev.filter((e) => e.type === 'item.completed' && e.item?.type === 'agent_message').at(-1)?.item.text ?? '',
        error: failed ? failed.error?.message ?? 'the turn failed' : u ? null : 'the log has no completed turn',
        fromStart: true,
        more: ev.some((e) => e.item?.type === 'collab_tool_call') ? 'its subagents' : undefined,
      };
    },
  },
  // pi -p --mode json …            Exits 0 even when the provider refused.
  pi: {
    knows: (ev) => ev.some((e) => e.type === 'session' && 'version' in e) && ev.some((e) => e.type === 'agent_start'),
    read(ev) {
      const said = ev.filter((e) => e.type === 'message_end' && e.message?.role === 'assistant').map((e) => e.message), uses = [];
      for (const m of said) if (m.usage) add(uses, { model: `${m.provider}/${m.model}`, input: m.usage.input, output: m.usage.output, cacheRead: m.usage.cacheRead, cacheWrite: m.usage.cacheWrite, cacheWriteLong: 0, maxPrompt: m.usage.input + m.usage.cacheRead + m.usage.cacheWrite, listCost: null });
      const last = said.at(-1), bad = !last || ['error', 'aborted'].includes(last.stopReason);
      return { uses, reply: words(last?.content), error: bad ? last?.errorMessage ?? 'the log has no reply' : null, fromStart: false };
    },
  },
};

/** What one use cost: { usd, floor }, or { why } when nobody can say. floor: it may have cost more. */
export function price(use, prices) {
  if (!use.model) return { why: 'the log names no model, and the side has no `model` file' };
  const p = prices.models[use.model] ?? prices.models[use.model.split('/').at(-1)];
  const prompt = use.input + use.cacheRead + use.cacheWrite + use.cacheWriteLong;
  const over = p?.upTo && (use.maxPrompt ?? prompt) > p.upTo;
  const kinds = ['input', 'output', 'cacheRead', 'cacheWrite', 'cacheWriteLong'].filter((k) => use[k] > 0);
  if (p && !(over && use.maxPrompt !== null) && kinds.every((k) => typeof p[k] === 'number')) return { usd: kinds.reduce((sum, k) => sum + use[k] * p[k], 0) / 1e6, floor: Boolean(over) };
  if (use.listCost !== null) return { usd: use.listCost, floor: false };
  if (!p) return { why: `no price for ${use.model}` };
  return { why: over ? `a prompt of ${use.model} was over ${p.upTo} tokens, where the price is higher` : `no ${kinds.filter((k) => typeof p[k] !== 'number').join(' or ')} price for ${use.model}` };
}

/** Reads one log. `asked` is the model the side was told to use; `base` the log of the session it resumed. */
export function readLog(text, { asked = null, base = null, prices }) {
  const ev = lines(text), [tool, adapter] = Object.entries(ADAPTERS).find(([, a]) => a.knows(ev)) ?? [];
  if (!adapter) return { tool: null, uses: [], reply: text, error: null, usd: null, floor: false, why: 'no adapter for this log' };
  const got = adapter.read(ev);
  for (const u of got.uses) u.model ??= asked;
  if (base !== null && got.fromStart) for (const b of readLog(base, { asked, prices }).uses) {
    const u = got.uses.find((x) => x.model === b.model);
    if (u) { for (const k of ['input', 'output', 'cacheRead', 'cacheWrite', 'cacheWriteLong']) u[k] -= b[k]; if (u.listCost !== null) u.listCost = b.listCost === null ? null : u.listCost - b.listCost; }
  }
  const costs = got.uses.map((u) => price(u, prices)), unknown = costs.find((c) => c.why);
  return { tool, ...got, usd: unknown || !costs.length ? null : costs.reduce((s, c) => s + c.usd, 0), floor: Boolean(got.more) || costs.some((c) => c.floor), why: unknown?.why ?? (costs.length ? undefined : 'the log has no token counts') };
}

export const loadPrices = (file) => JSON.parse(readFileSync(file ?? join(here, 'prices.json'), 'utf8'));
const text = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
const dirs = (at) => (existsSync(at) ? readdirSync(at, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : []);
export const sideModel = (dir) => text(join(dir, 'model'))?.trim() || null;

/** Every finished run of an eval, with its tokens and cost. */
export function readRuns(root, prices) {
  const runs = [];
  for (const c of dirs(join(root, 'runs'))) for (const side of dirs(join(root, 'runs', c))) for (const n of dirs(join(root, 'runs', c, side))) {
    const at = join(root, 'runs', c, side, n), facts = text(join(at, 'run.json'));
    if (!facts) { runs.push({ case: c, side, n, at, result: 'broken', why: 'it never finished', uses: [], usd: null, floor: false, costWhy: 'it never finished' }); continue; }
    const run = JSON.parse(facts), log = readLog(text(join(at, 'log.jsonl')) ?? '', { asked: run.model, base: text(join(root, 'sides', side, 'base.jsonl')), prices });
    const judged = text(join(at, 'judge.jsonl')), judge = judged === null ? null : readLog(judged, { asked: run.judgeModel, prices });
    runs.push({ ...run, at, tool: log.tool, uses: log.uses, usd: log.usd, floor: log.floor, costWhy: log.why, more: log.more, judgeUsd: judge?.usd ?? null, judgeUses: judge?.uses ?? null });
  }
  return runs;
}

/** Spent so far, runs and judge. `unknown` counts what has no figure. */
export function spent(runs) {
  const all = runs.flatMap((r) => [r.usd, ...(r.judgeUses ? [r.judgeUsd] : [])]);
  return { usd: all.reduce((s, x) => s + (x ?? 0), 0), unknown: all.filter((x) => x === null).length };
}

const usd = (x) => `$${x.toFixed(x < 0.01 ? 4 : x < 1 ? 3 : 2)}`;
const k = (x) => (x < 1000 ? String(Math.round(x)) : x < 1e6 ? `${(x / 1000).toFixed(x < 1e4 ? 1 : 0)}k` : `${(x / 1e6).toFixed(2)}M`);
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const range = (xs, show) => { const lo = show(Math.min(...xs)), hi = show(Math.max(...xs)); return xs.length < 2 || lo === hi ? show(mean(xs)) : `${show(mean(xs))} (${lo} to ${hi})`; };
const total = (r, key) => r.uses.reduce((s, u) => s + u[key], 0);
const named = (r) => (r.uses.length ? r.uses.map((u) => u.model ?? 'unknown') : [r.model ?? 'unknown']);

export function table(runs) {
  const rows = [], notes = [];
  const row = (c, side, all) => {
    const z = all.filter((r) => r.result !== 'broken'), costs = z.map((r) => r.usd);
    const passed = z.filter((r) => r.result === 'pass').length, known = z.length > 0 && costs.every((x) => x !== null), more = z.some((r) => r.floor) ? '+' : '';
    const tok = (key) => (z.length && z.every((r) => r.uses.length) ? k(mean(z.map((r) => total(r, key)))) : 'unknown');
    rows.push([c, side, [...new Set((z.length ? z : all).flatMap(named))].join(', '), `${passed} of ${z.length}`, known ? range(costs, usd) + more : 'unknown', known && passed ? usd(costs.reduce((s, x) => s + x, 0) / passed) + more : known ? 'none passed' : 'unknown', tok('input'), z.length && z.every((r) => r.uses.length) ? k(mean(z.map((r) => total(r, 'cacheWrite') + total(r, 'cacheWriteLong')))) : 'unknown', tok('cacheRead'), tok('output'), z.length ? range(z.map((r) => r.seconds), (x) => String(Math.round(x))) : '-']);
  };
  const cases = [...new Set(runs.map((r) => r.case))], sides = [...new Set(runs.map((r) => r.side))];
  for (const c of cases) for (const side of sides) { const z = runs.filter((r) => r.case === c && r.side === side); if (z.length) row(c, side, z); }
  if (cases.length > 1) for (const side of sides) row('**all**', side, runs.filter((r) => r.side === side));
  const head = ['case', 'side', 'model', 'passed', 'cost of a run', 'cost of a pass', 'new input', 'cache write', 'cache read', 'output', 'seconds'];
  let bad = false;
  for (const r of runs.filter((x) => x.result === 'broken')) { bad = true; notes.push(`BROKEN ${r.at}: ${r.why}. Not counted. Fix the cause, delete the folder and run it again.`); }
  const counts = cases.flatMap((c) => sides.map((s) => runs.filter((r) => r.case === c && r.side === s && r.result !== 'broken').length));
  if (new Set(counts).size > 1) { bad = true; notes.push('UNEVEN the sides or cases do not have the same number of runs. Finish them before you compare.'); }
  for (const why of new Set(runs.filter((r) => r.usd === null && r.result !== 'broken').map((r) => r.costWhy))) notes.push(`cost unknown: ${why}`);
  if (runs.some((r) => r.floor)) notes.push('+ means at least: the log can\'t show whether a request was long enough for a higher price, or leaves out subagents.');
  if (runs.some((r) => r.uses.length && r.tool === 'codex')) notes.push('This tool\'s log does not name its model. The model shown is the one asked for.');
  if (runs.some((r) => r.sandbox === false)) notes.push('Some runs had no sandbox: they could read and change this machine.');
  const judges = new Set(runs.flatMap((r) => (r.judgeUses ? r.judgeUses.map((u) => u.model) : [])));
  for (const j of judges) if (runs.some((r) => named(r).includes(j))) notes.push(`WARN the judge ${j} is also on trial.`);
  const s = spent(runs);
  notes.push(`${runs.length} runs, ${usd(s.usd)} in all${judges.size ? `, with the judge (${[...judges].join(', ')})` : ''}${s.unknown ? `, and ${s.unknown} with no known cost` : ''}.`);
  return { head, rows, notes, bad };
}

const main = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (main) {
  const args = process.argv.slice(2), take = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const prices = loadPrices(take('--prices')), asked = take('--model') ?? null, json = args.includes('--json'), rest = args.filter((a) => !a.startsWith('--'));
  if (!rest.length) { console.error('usage: node tally.mjs <eval> [--json] | --log <file>... [--model <id>]   [--prices <file>]'); process.exit(2); }
  if (args.includes('--log')) {
    for (const file of rest) {
      const r = readLog(readFileSync(file, 'utf8'), { asked, prices });
      console.log(json ? JSON.stringify({ file, ...r }) : `${file}: ${r.tool ?? 'unknown tool'}, ${r.usd === null ? `cost unknown (${r.why})` : usd(r.usd) + (r.floor ? '+' : '')}${r.error ? `, ERROR ${r.error}` : ''}`);
      if (!json) for (const u of r.uses) console.log(`  ${u.model ?? 'model unknown'}: ${u.input} input, ${u.cacheWrite + u.cacheWriteLong} cache write, ${u.cacheRead} cache read, ${u.output} output`);
    }
    process.exit(0);
  }
  const runs = readRuns(rest[0], prices);
  if (!runs.length) { console.error(`no runs in ${join(rest[0], 'runs')}`); process.exit(2); }
  const t = table(runs);
  if (json) console.log(JSON.stringify({ pricesChecked: prices.checked, runs, notes: t.notes }, null, 2));
  else {
    for (const r of [t.head, t.head.map(() => '---'), ...t.rows]) console.log(`| ${r.join(' | ')} |`);
    console.log(`\nList prices checked ${prices.checked}. Means, with the lowest and highest run.`);
    for (const n of t.notes) console.log(n);
  }
  process.exit(t.bad ? 1 : 0);
}
