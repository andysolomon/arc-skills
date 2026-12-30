#!/usr/bin/env node
// Interleaved A-B-B-A benchmark and peak-RSS memory gate.
// Runs baseline (A) and candidate (B) in interleaved A-B-B-A order to cancel host drift,
// failing closed if median wall time or peak RSS regresses past the allowed threshold.
//
//   node arc-verification/scripts/bench-abba.ts \
//     --base "<cmd>" --candidate "<cmd>" [--pairs 2] [--max-time-pct 10] [--max-ram-pct 15]
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { NodeRuntime, NodeServices } from "@effect/platform-node";

interface Sample {
  readonly ms: number;
  readonly rssKb: number;
}

const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

const parseRssKb = (stderr: string): number => {
  // macOS `/usr/bin/time -l`: "12345678  maximum resident set size" (bytes)
  const mac = stderr.match(/(\d+)\s+maximum resident set size/i);
  if (mac?.[1]) return Math.round(Number(mac[1]) / 1024);
  // GNU `/usr/bin/time -v`: "Maximum resident set size (kbytes): 12345"
  const gnu = stderr.match(/Maximum resident set size \(kbytes\):\s*(\d+)/i);
  if (gnu?.[1]) return Number(gnu[1]);
  return 0;
};

const measureWithRss = (cmd: string): Sample => {
  const isMac = process.platform === "darwin";
  const timeFlag = isMac ? "-l" : "-v";
  const start = performance.now();
  // Capture `/usr/bin/time` stderr cleanly without failing on exit 0.
  const wrapped = `{ /usr/bin/time ${timeFlag} sh -c ${JSON.stringify(cmd)} >/dev/null; } 2>&1`;
  const stderr = execFileSync("sh", ["-c", wrapped], { encoding: "utf8" });
  const ms = performance.now() - start;
  return { ms, rssKb: parseRssKb(stderr) };
};

const bench = Command.make(
  "bench-abba",
  {
    base: Flag.String("base").pipe(Flag.withDescription("Baseline command (A)")),
    candidate: Flag.String("candidate").pipe(Flag.withDescription("Candidate command (B)")),
    pairs: Flag.Int("pairs").pipe(Flag.withDefault(2), Flag.withDescription("Number of A-B-B-A quads (default 2 = 4 runs each)")),
    maxTimePct: Flag.Finite("max-time-pct").pipe(Flag.withDefault(10), Flag.withDescription("Max allowed median wall-time regression %")),
    maxRamPct: Flag.Finite("max-ram-pct").pipe(Flag.withDefault(15), Flag.withDescription("Max allowed median peak-RSS regression %")),
    minMsDelta: Flag.Finite("min-ms-delta").pipe(Flag.withDefault(15), Flag.withDescription("Ignore wall-time jitter smaller than this many ms")),
  },
  Effect.fnUntraced(function* ({ base, candidate, pairs, maxTimePct, maxRamPct, minMsDelta }) {
    if (pairs < 1) {
      yield* Console.error("FAIL --pairs must be at least 1");
      process.exitCode = 2;
      return;
    }
    const baseSamples: Array<Sample> = [];
    const candSamples: Array<Sample> = [];
    // Interleaved A-B-B-A sequence cancels monotonic host drift.
    for (let i = 0; i < pairs; i++) {
      baseSamples.push(measureWithRss(base));
      candSamples.push(measureWithRss(candidate));
      candSamples.push(measureWithRss(candidate));
      baseSamples.push(measureWithRss(base));
    }

    const baseMs = median(baseSamples.map((s) => s.ms));
    const candMs = median(candSamples.map((s) => s.ms));
    const baseRss = median(baseSamples.map((s) => s.rssKb));
    const candRss = median(candSamples.map((s) => s.rssKb));

    const msDelta = candMs - baseMs;
    const timePct = baseMs > 0 ? (msDelta / baseMs) * 100 : 0;
    const ramPct = baseRss > 0 ? ((candRss - baseRss) / baseRss) * 100 : 0;

    yield* Console.log(
      `ABBA (${pairs * 2} runs each): time ${baseMs.toFixed(1)}ms -> ${candMs.toFixed(1)}ms (${timePct >= 0 ? "+" : ""}${timePct.toFixed(1)}%), peak RSS ${baseRss.toFixed(0)}KB -> ${candRss.toFixed(0)}KB (${ramPct >= 0 ? "+" : ""}${ramPct.toFixed(1)}%)`,
    );

    const failures: Array<string> = [];
    if (msDelta > minMsDelta && timePct > maxTimePct) {
      failures.push(`time regressed +${timePct.toFixed(1)}% (limit +${maxTimePct}%)`);
    }
    if (baseRss > 0 && ramPct > maxRamPct) {
      failures.push(`peak RSS regressed +${ramPct.toFixed(1)}% (limit +${maxRamPct}%)`);
    }
    if (failures.length > 0) {
      yield* Console.error(`FAIL ${failures.join("; ")}`);
      process.exitCode = 1;
      return;
    }
    yield* Console.log("PASS interleaved A-B-B-A benchmark gate");
  }),
);

if (import.meta.main) {
  Command.run(bench, { version: "0.1.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
