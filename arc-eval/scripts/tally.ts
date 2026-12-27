#!/usr/bin/env node
/**
 * Adds up what the runs of an eval used and cost, and how many passed. Offline.
 *
 *   node tally.ts <eval>                a table for the runs that run.ts left in <eval>/runs
 *   node tally.ts <eval> --json         the same, as JSON
 *   node tally.ts <eval> --html <file>  the same, as a page to send or open on a phone
 *   node tally.ts --log <file>...       tokens and cost of saved logs, from any tool logs.ts knows
 *
 * --prices <file> replaces the prices.json beside this script.
 * Exit 1 when the table can't be trusted yet: a broken run, or sides with different run counts.
 */
import { Console, Effect, FileSystem, Option, Path, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { folders, main, readText, stop, Stop } from "./lib.ts";
import { loadPrices, readLog, type Kind, type LogReading, type Prices, type Use } from "./logs.ts";
import { reportPage } from "./report.ts";

/** What run.json says about a finished run. */
export const RunFacts = Schema.Struct({
  case: Schema.String, side: Schema.String, n: Schema.Int, model: Schema.NullOr(Schema.String),
  started: Schema.String, seconds: Schema.Finite, exit: Schema.Int, sandbox: Schema.Boolean,
  /** It ran out of time. */
  late: Schema.Boolean,
  /** Why the run says nothing about its side. */
  lost: Schema.NullOr(Schema.String),
  judgeModel: Schema.optionalKey(Schema.NullOr(Schema.String)),
  result: Schema.Literals(["pass", "fail", "broken"]),
  why: Schema.optionalKey(Schema.String),
});
export type RunFacts = typeof RunFacts.Type;
export const readFacts = Schema.decodeUnknownOption(Schema.fromJsonString(RunFacts));

export interface Run {
  readonly case: string;
  readonly side: string;
  readonly n: number;
  /** The folder of the run. */
  readonly at: string;
  readonly result: RunFacts["result"];
  readonly why?: string | undefined;
  /** What run.json says, or null when the run never finished. */
  readonly facts: RunFacts | null;
  readonly log: LogReading;
  readonly judge: LogReading | null;
}

export const sideModel = Effect.fnUntraced(function* (dir: string) {
  const path = yield* Path.Path;
  return (yield* readText(path.join(dir, "model")))?.trim() || null;
});

const readRun = Effect.fnUntraced(function* (root: string, name: string, side: string, n: string, prices: Prices) {
  const path = yield* Path.Path;
  const at = path.join(root, "runs", name, side, n);
  const facts = Option.getOrNull(readFacts((yield* readText(path.join(at, "run.json"))) ?? ""));
  if (facts === null) {
    const why = "it never finished";
    return { case: name, side, n: Number(n), at, result: "broken", why, facts, log: { tool: null, uses: [], reply: "", error: why, usd: null, floor: false, why }, judge: null } satisfies Run;
  }
  const log = readLog((yield* readText(path.join(at, "log.jsonl"))) ?? "", { asked: facts.model, base: yield* readText(path.join(root, "sides", side, "base.jsonl")), prices });
  const judged = yield* readText(path.join(at, "judge.jsonl"));
  const judge = judged === null ? null : readLog(judged, { asked: facts.judgeModel ?? null, prices });
  return { case: name, side, n: facts.n, at, result: facts.result, why: facts.why, facts, log, judge } satisfies Run;
});

/** Every run of an eval, with its tokens and cost. */
export const readRuns = Effect.fn("readRuns")(function* (root: string, prices: Prices) {
  const path = yield* Path.Path;
  const runs: Array<Run> = [];
  for (const name of yield* folders(path.join(root, "runs"))) {
    for (const side of yield* folders(path.join(root, "runs", name))) {
      for (const n of yield* folders(path.join(root, "runs", name, side))) runs.push(yield* readRun(root, name, side, n, prices));
    }
  }
  return runs;
});

/** Spent so far, runs and judge. `unknown` counts what has no figure. */
export const spent = (runs: ReadonlyArray<Run>) => {
  const all = runs.flatMap((r) => [r.log.usd, ...(r.judge === null ? [] : [r.judge.usd])]);
  return { usd: all.reduce<number>((sum, x) => sum + (x ?? 0), 0), unknown: all.filter((x) => x === null).length };
};

const dollars = (x: number) => `$${x.toFixed(x < 0.01 ? 4 : x < 1 ? 3 : 2)}`;
const count = (x: number) => (x < 1000 ? String(Math.round(x)) : x < 1e6 ? `${(x / 1000).toFixed(x < 1e4 ? 1 : 0)}k` : `${(x / 1e6).toFixed(2)}M`);
const sum = (xs: ReadonlyArray<number>) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: ReadonlyArray<number>) => sum(xs) / xs.length;
const range = (xs: ReadonlyArray<number>, show: (x: number) => string) => {
  const [low, high] = [show(Math.min(...xs)), show(Math.max(...xs))];
  return low === high ? show(mean(xs)) : `${show(mean(xs))} (${low} to ${high})`;
};
const modelsOf = (uses: ReadonlyArray<Use>) => uses.map((u) => u.model ?? "unknown");
const named = (r: Run) => (r.log.uses.length > 0 ? modelsOf(r.log.uses) : [r.facts?.model ?? "unknown"]);

const HEAD = ["case", "side", "model", "passed", "cost of a run", "cost of a pass", "new input", "cache write", "cache read", "output", "seconds"] as const;
export interface Table {
  readonly head: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<ReadonlyArray<string>>;
  readonly notes: ReadonlyArray<string>;
  /** It can't be trusted yet. */
  readonly bad: boolean;
}

const row = (name: string, side: string, all: ReadonlyArray<Run>): ReadonlyArray<string> => {
  const runs = all.filter((r) => r.result !== "broken");
  const costs = runs.flatMap((r) => (r.log.usd === null ? [] : [r.log.usd]));
  const known = runs.length > 0 && costs.length === runs.length;
  const more = runs.some((r) => r.log.floor) ? "+" : "";
  const passed = runs.filter((r) => r.result === "pass").length;
  const counted = runs.length > 0 && runs.every((r) => r.log.uses.length > 0);
  const tokens = (...kinds: ReadonlyArray<Kind>) => (counted ? count(mean(runs.map((r) => sum(r.log.uses.flatMap((u) => kinds.map((k) => u[k])))))) : "unknown");
  return [
    name, side, [...new Set((runs.length > 0 ? runs : all).flatMap(named))].join(", "), `${passed} of ${runs.length}`,
    known ? range(costs, dollars) + more : "unknown",
    !known ? "unknown" : passed === 0 ? "none passed" : dollars(sum(costs) / passed) + more,
    tokens("input"), tokens("cacheWrite", "cacheWriteLong"), tokens("cacheRead"), tokens("output"),
    runs.length > 0 ? range(runs.map((r) => r.facts?.seconds ?? 0), (x) => String(Math.round(x))) : "-",
  ];
};

export const table = (runs: ReadonlyArray<Run>): Table => {
  const cases = [...new Set(runs.map((r) => r.case))];
  const sides = [...new Set(runs.map((r) => r.side))];
  const of = (name: string, side: string) => runs.filter((r) => r.case === name && r.side === side);
  const rows = cases.flatMap((c) => sides.filter((s) => of(c, s).length > 0).map((s) => row(c, s, of(c, s))));
  if (cases.length > 1) rows.push(...sides.map((s) => row("all cases", s, runs.filter((r) => r.side === s))));

  const broken = runs.filter((r) => r.result === "broken");
  const counts = new Set(cases.flatMap((c) => sides.map((s) => of(c, s).filter((r) => r.result !== "broken").length)));
  const judges = [...new Set(runs.flatMap((r) => modelsOf(r.judge?.uses ?? [])))];
  const total = spent(runs);
  const notes = broken.map((r) => `BROKEN ${r.at}: ${r.why}. Not counted. Fix the cause, delete the folder and run it again.`);
  if (counts.size > 1) notes.push("UNEVEN the sides or cases do not have the same number of runs. Finish them before you compare.");
  for (const why of new Set(runs.filter((r) => r.log.usd === null && r.result !== "broken").map((r) => r.log.why))) notes.push(`cost unknown: ${why}`);
  if (runs.some((r) => r.log.floor)) notes.push("+ means at least: the log can't show whether a request was long enough for a higher price, or leaves out subagents.");
  if (runs.some((r) => r.log.tool === "codex" && r.log.uses.length > 0)) notes.push("This tool's log does not name its model. The model shown is the one asked for.");
  if (runs.some((r) => r.facts?.sandbox === false)) notes.push("Some runs had no sandbox: they could read and change this machine.");
  for (const j of judges) if (runs.some((r) => named(r).includes(j))) notes.push(`WARN the judge ${j} is also on trial.`);
  notes.push(`${runs.length} runs, ${dollars(total.usd)} in all${judges.length > 0 ? `, with the judge (${judges.join(", ")})` : ""}${total.unknown > 0 ? `, and ${total.unknown} with no known cost` : ""}.`);
  return { head: HEAD, rows, notes, bad: broken.length > 0 || counts.size > 1 };
};

const tallyLogs = Effect.fnUntraced(function* (files: ReadonlyArray<string>, asked: string | null, json: boolean, prices: Prices) {
  const fs = yield* FileSystem.FileSystem;
  for (const file of files) {
    const r = readLog(yield* fs.readFileString(file), { asked, prices });
    if (json) {
      yield* Console.log(JSON.stringify({ file, ...r }));
      continue;
    }
    const cost = r.usd === null ? `cost unknown (${r.why})` : dollars(r.usd) + (r.floor ? "+" : "");
    yield* Console.log(`${file}: ${r.tool ?? "unknown tool"}, ${cost}${r.error === null ? "" : `, ERROR ${r.error}`}`);
    for (const u of r.uses) yield* Console.log(`  ${u.model ?? "model unknown"}: ${u.input} input, ${u.cacheWrite + u.cacheWriteLong} cache write, ${u.cacheRead} cache read, ${u.output} output`);
  }
});

const tally = Command.make(
  "tally",
  {
    paths: Argument.String("path").pipe(Argument.atLeast(1), Argument.withDescription("The eval folder, or log files with --log")),
    log: Flag.Boolean("log").pipe(Flag.withDefault(false), Flag.withDescription("Read saved logs instead of an eval")),
    json: Flag.Boolean("json").pipe(Flag.withDefault(false), Flag.withDescription("Print JSON")),
    html: Flag.String("html").pipe(Flag.optional, Flag.withDescription("Write the table to this file as a page")),
    model: Flag.String("model").pipe(Flag.optional, Flag.withDescription("The model of a log that names none")),
    prices: Flag.String("prices").pipe(Flag.optional, Flag.withDescription("A price list to use instead of prices.json")),
  },
  Effect.fnUntraced(function* (args) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const prices = yield* loadPrices(Option.getOrUndefined(args.prices));
    if (args.log) return yield* tallyLogs(args.paths, Option.getOrNull(args.model), args.json, prices);
    const [root = "", ...others] = args.paths;
    if (others.length > 0) return yield* stop("give one eval folder, or --log for log files");
    const runs = yield* readRuns(root, prices);
    if (runs.length === 0) return yield* stop(`no runs in ${path.join(root, "runs")}`);
    const all = table(runs);
    const about = `List prices checked ${prices.checked}. Means, with the lowest and highest run.`;
    if (args.json) yield* Console.log(JSON.stringify({ pricesChecked: prices.checked, runs, notes: all.notes }, null, 2));
    else {
      for (const cells of [all.head, all.head.map(() => "---"), ...all.rows]) yield* Console.log(`| ${cells.join(" | ")} |`);
      yield* Console.log(`\n${about}`);
      for (const note of all.notes) yield* Console.log(note);
    }
    if (Option.isSome(args.html)) {
      yield* fs.writeFileString(args.html.value, yield* reportPage({ title: path.basename(path.resolve(root)), about, table: all }));
      yield* Console.error(`page: ${path.resolve(args.html.value)}`);
    }
    if (all.bad) return yield* new Stop({ message: "Not ready to compare: see BROKEN and UNEVEN above.", code: 1 });
  }),
).pipe(Command.withDescription("Add up what the runs of an eval used and cost, and how many passed"));

if (import.meta.main) main(Command.run(tally, { version: "0.1.0" }));
