#!/usr/bin/env node
/**
 * Runs the cases of an eval, one at a time, each in its own sandbox. Finished runs are kept, so
 * the same command carries on where it stopped.
 *
 *   node run.ts <eval> --budget <usd> [--times 1] [--case <c>] [--side <s>] [--timeout <minutes>]
 *   node run.ts <eval> --recheck      grades the runs already there again, after a change to a check
 *
 *   <eval>/needs                    what every sandbox needs from this machine (optional)
 *   <eval>/sides/<side>/run.sh      the way on trial: does $PROMPT in the current folder, log on stdout
 *   <eval>/sides/<side>/model       the exact model id, given to run.sh as $MODEL
 *   <eval>/sides/<side>/needs       what this side needs from this machine
 *   <eval>/sides/<side>/files/      laid over the case's files, such as a skill or an AGENTS.md
 *   <eval>/sides/<side>/base.jsonl  the log of the session it resumes (references/logs.md)
 *   <eval>/cases/<case>/prompt.md   the request
 *   <eval>/cases/<case>/files/      the folder the work starts from
 *   <eval>/cases/<case>/check.sh    exit 0 is a pass. Starts in a copy of what the run left, without the
 *                                   side's own files or .git. Sees $CASE, $REPLY, $LOG and $DIFF. No network
 *   <eval>/cases/<case>/judge.md    what to ask the judge once the check passes (optional)
 *   <eval>/judge/{run.sh,model,needs}   the judge, shaped like a side
 *
 * Lines of a `needs` file. A sandbox sees the system read-only, and nothing of the home folder but these:
 *   ro <path> [<path in the sandbox>]     rw <path> [<path in the sandbox>]     env NAME[=value]
 *
 * The sandbox is bubblewrap, which is Linux only. --no-sandbox runs without one, for a machine or
 * container you can throw away. --allow-tmpfs keeps runs in memory.
 * Stops at the first run that breaks, and before a run once the budget is spent (exit 3).
 */
import { Clock, Config, Console, Context, Duration, Effect, FileSystem, Option, Path, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { ChildProcess } from "effect/process";
import { capture, folders, main, readText, stop } from "./lib.ts";
import { loadPrices, readLog, type Prices } from "./logs.ts";
import { readFacts, readRuns, sideModel, spent, type RunFacts } from "./tally.ts";

/** What stays the same for every run of this command. */
class Setup extends Context.Service<Setup, {
  readonly root: string;
  readonly home: string;
  readonly user: string;
  readonly searchPath: string;
  readonly boxed: boolean;
  readonly minutes: number;
  readonly prices: Prices;
}>()("arc-eval/Setup") {}

const need = Effect.fnUntraced(function* (file: string) {
  const { root } = yield* Setup;
  const path = yield* Path.Path;
  return (yield* readText(file)) ?? (yield* stop(`${path.relative(root, file)} is missing`));
});

const names = Effect.fnUntraced(function* (kind: "cases" | "sides", only: Option.Option<string>) {
  const { root } = yield* Setup;
  const path = yield* Path.Path;
  const all = yield* folders(path.join(root, kind));
  const odd = all.find((name) => !/^[\w.-]+$/.test(name));
  if (odd !== undefined) return yield* stop(`${kind}/${odd}: use only letters, digits, dots and dashes in a name`);
  const want = Option.getOrUndefined(only);
  if (all.length === 0 || (want !== undefined && !all.includes(want))) return yield* stop(`no ${kind}/${want ?? ""} in ${root}`);
  return want === undefined ? all : [want];
});

interface Needs {
  readonly mounts: ReadonlyArray<string>;
  readonly env: Readonly<Record<string, string>>;
}

/** Reads the `needs` files of these folders. */
const needs = Effect.fnUntraced(function* (...from: ReadonlyArray<string>) {
  const { home, boxed } = yield* Setup;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const mounts: Array<string> = [];
  const env: Record<string, string> = {};
  for (const folder of from) {
    const file = path.join(folder, "needs");
    const full = (p: string) => (/^~(\/|$)/.test(p) ? path.join(home, p.slice(1)) : path.resolve(folder, p));
    const lines = ((yield* readText(file)) ?? "").split("\n").map((l) => l.trim()).filter((l) => l !== "" && !l.startsWith("#"));
    for (const line of lines) {
      const [how, what, to] = line.split(/\s+/);
      if (how === "env" && what !== undefined) {
        const at = what.indexOf("=");
        const name = at < 0 ? what : what.slice(0, at);
        const value = at < 0 ? Option.getOrUndefined(yield* Config.option(Config.String(name))) : what.slice(at + 1).replace(/^~(?=\/|$)/, home);
        if (value === undefined) return yield* stop(`${file}: ${name} is not set`);
        env[name] = value;
      } else if ((how === "ro" || how === "rw") && what !== undefined) {
        if (!(yield* fs.exists(full(what)))) return yield* stop(`${file}: ${what} doesn't exist`);
        if (!boxed && to !== undefined) return yield* stop(`${file}: "${line}" puts a file somewhere else, which takes a sandbox`);
        mounts.push(how === "ro" ? "--ro-bind" : "--bind", full(what), full(to ?? what));
      } else return yield* stop(`${file}: can't read "${line}"`);
    }
  }
  return { mounts, env } satisfies Needs;
});

const SYSTEM = [
  "--unshare-pid", "--unshare-ipc", "--new-session", "--die-with-parent", "--clearenv", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/run",
  ...["/run/systemd/resolve", "/run/NetworkManager/resolv.conf", "/run/current-system"].flatMap((p) => ["--ro-bind-try", p, p]),
];
/** Bash opens the log files itself, so a program that outlives the run can't hold up its end. */
const TO_FILES = 'out=$1 err=$2; shift 2; exec "$@" >"$out" 2>"$err"';

interface Box {
  readonly work: string;
  readonly scratch: string;
  readonly out: string;
  readonly err: string;
  readonly from?: Needs;
  readonly env?: Readonly<Record<string, string>>;
  /** Files of the eval that the script may read. */
  readonly see?: ReadonlyArray<string>;
  readonly net?: boolean;
}

/** Runs a script with bash in `work`. In the sandbox the folder is ~/work, whatever its real name says. */
const box = Effect.fn("box")(function* (script: string, { work, scratch, out, err, from = { mounts: [], env: {} }, env = {}, see = [], net = true }: Box) {
  const { root, home, user, searchPath, boxed, minutes } = yield* Setup;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const [ownHome, ownTmp] = [path.join(scratch, "home"), path.join(scratch, "tmp")];
  for (const dir of [ownHome, ownTmp]) yield* fs.makeDirectory(dir, { recursive: true });
  const inside = boxed ? path.join(home, "work") : work;
  const all: Record<string, string> = { HOME: home, PATH: searchPath, USER: user, LANG: "C.UTF-8", TERM: "dumb", ...(boxed ? {} : { TMPDIR: ownTmp }), ...from.env, ...env };
  const walls = boxed
    ? ["bwrap", ...SYSTEM, ...(net ? [] : ["--unshare-net"]), "--bind", ownTmp, "/tmp", "--bind", ownHome, home,
      ...(path.relative(home, root).startsWith("..") ? ["--tmpfs", root] : []), ...from.mounts, ...see.flatMap((p) => ["--ro-bind", p, p]), "--bind", work, inside, "--chdir", inside,
      ...Object.entries(all).flatMap(([name, value]) => ["--setenv", name, value])]
    : [];
  const began = yield* Clock.currentTimeMillis;
  const since = Effect.map(Clock.currentTimeMillis, (now) => (now - began) / 1000);
  // Closing the scope kills the whole process group, whether the script ended, ran late or was interrupted.
  const ended = yield* ChildProcess.make("bash", ["-c", TO_FILES, "bash", out, err, ...walls, "bash", "-c", script], {
    cwd: work, env: boxed ? {} : all, extendEnv: boxed, stdin: "ignore", stdout: "ignore", stderr: "ignore", killSignal: "SIGKILL",
  }).pipe(
    Effect.flatMap((child) => child.exitStatus),
    Effect.flatMap((status) => Effect.map(since, (seconds) => ({ exit: status._tag === "Exited" ? Number(status.code) : 137, seconds }))),
    Effect.scoped,
    Effect.timeoutOption(Duration.minutes(minutes)),
    // Some package caches are read-only.
    Effect.ensuring(Effect.ignore(Effect.andThen(capture("chmod", ["-R", "u+w", scratch]), fs.remove(scratch, { recursive: true, force: true })))),
  );
  return Option.isSome(ended) ? { ...ended.value, late: false } : { exit: 137, seconds: yield* since, late: true };
});

const git = (work: string, ...args: ReadonlyArray<string>) =>
  capture("git", ["-c", "user.name=dev", "-c", "user.email=dev@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: work, env: { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });

/** Copies what a run left as it is, links included. */
const clone = Effect.fnUntraced(function* (from: string, to: string) {
  const { code, err } = yield* capture("cp", ["-a", from, to]);
  if (code !== 0) return yield* stop(`can't copy ${from}: ${err.trim()}`, 1);
});

/** Copies a folder. A link that stays inside it is kept, and any other is followed, so an installed skill is copied whole. */
const follow = (from: string, to: string, top = from): Effect.Effect<void, Effect.Error<ReturnType<FileSystem.FileSystem["stat"]>>, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if ((yield* fs.lstat(from)).type === "SymbolicLink") {
      const target = yield* fs.readLink(from);
      if (!path.isAbsolute(target) && !path.relative(top, path.resolve(path.dirname(from), target)).startsWith("..")) {
        if (!(yield* fs.exists(to))) yield* fs.symlink(target, to);
        return;
      }
    }
    if ((yield* fs.stat(from)).type !== "Directory") return yield* fs.copyFile(from, to);
    yield* fs.makeDirectory(to, { recursive: true });
    for (const name of yield* fs.readDirectory(from)) yield* follow(path.join(from, name), path.join(to, name), top);
  });

/** The case's files, with the side's over them. */
const lay = Effect.fnUntraced(function* (work: string, ...from: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(work, { recursive: true });
  for (const folder of from) if (yield* fs.exists(folder)) yield* follow(yield* fs.realPath(folder), work);
});

/** Takes the side's own files out again, unless the run changed them: they are large, and they tell a judge which side it is. */
const lift = (work: string, files: string, under: string): Effect.Effect<void, Effect.Error<ReturnType<FileSystem.FileSystem["stat"]>>, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (!(yield* fs.exists(files))) return;
    for (const name of yield* fs.readDirectory(files)) {
      const [mine, theirs, first] = [path.join(files, name), path.join(work, name), path.join(under, name)];
      const now = yield* Effect.option(fs.lstat(theirs));
      if (Option.isNone(now)) continue;
      const isLink = (yield* fs.lstat(mine)).type === "SymbolicLink";
      if (now.value.type === "SymbolicLink") {
        if (isLink && (yield* fs.readLink(mine)) === (yield* fs.readLink(theirs))) yield* fs.remove(theirs);
      } else if ((yield* fs.stat(mine)).type === "Directory") {
        if (now.value.type !== "Directory") continue;
        yield* lift(theirs, mine, first);
        if ((yield* fs.readDirectory(theirs)).length === 0) yield* fs.remove(theirs, { recursive: true });
      } else if (now.value.type === "File" && same(yield* fs.readFile(mine), yield* fs.readFile(theirs))) {
        yield* fs.remove(theirs);
        if (yield* fs.exists(first)) yield* fs.copyFile(first, theirs);
      }
    }
  });
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** Runs the check on a copy, so that what the run left stays as evidence. */
const check = Effect.fn("check")(function* (name: string, at: string) {
  const { root } = yield* Setup;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const work = path.join(at, "copy");
  const folder = path.join(root, "cases", name);
  const see = { CASE: folder, REPLY: path.join(at, "reply.txt"), LOG: path.join(at, "log.jsonl"), DIFF: path.join(at, "changes.diff") };
  const [out, err] = [path.join(at, "check.log"), path.join(at, "check.err")];
  yield* fs.remove(work, { recursive: true, force: true });
  yield* clone(path.join(at, "work"), work);
  const got = yield* box(yield* need(path.join(folder, "check.sh")), { work, scratch: path.join(at, "scratch"), out, err, from: yield* needs(root), net: false, see: Object.values(see), env: see });
  yield* fs.remove(work, { recursive: true, force: true });
  const said = ((yield* fs.readFileString(out)) + (yield* fs.readFileString(err))).trim().slice(-300);
  return { pass: got.exit === 0, said, lost: got.late || got.exit === 126 || got.exit === 127 ? `check.sh did not run (exit ${got.exit}): ${said}` : null };
});

/** A check that passes before any work was done can't tell a good run from none. */
const proveCheck = Effect.fn("proveCheck")(function* (name: string) {
  const { root } = yield* Setup;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const at = path.join(root, `.proof-${name}`);
  const clear = fs.remove(at, { recursive: true, force: true });
  yield* clear;
  const got = yield* Effect.gen(function* () {
    yield* lay(path.join(at, "work"), path.join(root, "cases", name, "files"));
    for (const file of ["reply.txt", "log.jsonl", "changes.diff"]) yield* fs.writeFileString(path.join(at, file), "");
    return yield* check(name, at);
  }).pipe(Effect.ensuring(Effect.ignore(clear)));
  if (got.lost !== null) return yield* stop(`cases/${name}/${got.lost}`);
  if (got.pass) return yield* stop(`cases/${name}/check.sh passes on the untouched files with an empty reply. Make it look for what the work should produce.`);
});

type Ran = Omit<RunFacts, "result" | "why">;

/** Decides one run from what it left, and writes run.json. */
const grade = Effect.fn("grade")(function* (at: string, ran: Ran) {
  const { root, prices } = yield* Setup;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const say = (result: RunFacts["result"], why?: string, more: Partial<Ran> = {}) => {
    const facts: RunFacts = { ...ran, ...more, result, ...(why === undefined ? {} : { why }) };
    return Effect.as(fs.writeFileString(path.join(at, "run.json"), JSON.stringify(facts, null, 2)), facts);
  };
  if (ran.late) return yield* say("fail", `it was not done after ${Math.round(ran.seconds)} seconds`);
  if (ran.lost !== null) return yield* say("broken", ran.lost);
  const checked = yield* check(ran.case, at);
  const ask = yield* readText(path.join(root, "cases", ran.case, "judge.md"));
  if (checked.lost !== null) return yield* say("broken", checked.lost);
  if (!checked.pass) return yield* say("fail", checked.said);
  if (ask === null) return yield* say("pass");

  const judge = path.join(root, "judge");
  const [log, bench] = [path.join(at, "judge.jsonl"), path.join(at, "copy")];
  let judgeModel = ran.judgeModel ?? null;
  if (!(yield* fs.exists(log))) {
    judgeModel = yield* sideModel(judge);
    const request = (yield* need(path.join(root, "cases", ran.case, "prompt.md"))).trim();
    yield* fs.makeDirectory(bench, { recursive: true });
    yield* clone(path.join(at, "work"), path.join(bench, "work"));
    yield* fs.copyFile(path.join(at, "reply.txt"), path.join(bench, "reply.txt"));
    yield* box(yield* need(path.join(judge, "run.sh")), {
      work: bench, scratch: path.join(at, "scratch"), out: log, err: path.join(at, "judge.err"), from: yield* needs(root, judge),
      env: {
        PROMPT: `Judge a piece of work. The request was:\n\n${request}\n\nThe files it left are in work/, and its reply is in reply.txt. Change nothing. ${ask.trim()}\n\nGive your reason in one or two sentences. Then end with a line that says only PASS or FAIL.`,
        ...(judgeModel === null ? {} : { MODEL: judgeModel }),
      },
    });
    yield* fs.remove(bench, { recursive: true, force: true });
  }
  const judged = readLog(yield* fs.readFileString(log), { asked: judgeModel, prices });
  const verdict = judged.reply.match(/^\W*(PASS|FAIL)\W*$/gm)?.at(-1);
  if (judged.error !== null || verdict === undefined) return yield* say("broken", `the judge gave no verdict: ${judged.error ?? judged.reply.slice(-200)}`, { judgeModel });
  return yield* say(verdict.includes("PASS") ? "pass" : "fail", `judge: ${judged.reply.trim()}`, { judgeModel });
});

const runOne = Effect.fn("runOne")(function* (name: string, side: string, n: number) {
  const { root, boxed, prices } = yield* Setup;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const [dir, folder] = [path.join(root, "sides", side), path.join(root, "cases", name)];
  const at = path.join(root, "runs", name, side, String(n));
  const [work, scratch, log, diff, errors] = [path.join(at, "work"), path.join(at, "scratch"), path.join(at, "log.jsonl"), path.join(at, "changes.diff"), path.join(at, "stderr.log")];
  const model = yield* sideModel(dir);
  const prompt = (yield* need(path.join(folder, "prompt.md"))).trim();
  const script = yield* need(path.join(dir, "run.sh"));
  const from = yield* needs(root, dir);

  yield* lay(work, path.join(folder, "files"), path.join(dir, "files"));
  yield* git(work, "init", "-q", "-b", "main", ".");
  yield* git(work, "add", "-A");
  yield* git(work, "commit", "-q", "--allow-empty", "-m", "start");
  const start = (yield* git(work, "rev-parse", "HEAD")).out.trim();
  const started = new Date(yield* Clock.currentTimeMillis).toISOString();
  const ran = yield* box(script, { work, scratch, from, env: { PROMPT: prompt, ...(model === null ? {} : { MODEL: model }) }, out: log, err: errors });

  const got = readLog(yield* fs.readFileString(log), { asked: model, base: yield* readText(path.join(dir, "base.jsonl")), prices });
  yield* fs.writeFileString(path.join(at, "reply.txt"), got.reply);
  yield* fs.writeFileString(diff, "");
  // The run may have changed the repo's git settings, so git runs in the sandbox too.
  if (start !== "") yield* box(`git add -A && git diff --cached ${start}`, { work, scratch, net: false, out: diff, err: "/dev/null" });
  yield* lift(work, path.join(dir, "files"), path.join(folder, "files"));
  yield* fs.remove(path.join(work, ".git"), { recursive: true, force: true });
  const lost = got.error ?? (ran.exit === 0 ? null : `run.sh exited ${ran.exit}: ${(yield* fs.readFileString(errors)).trim().slice(-300)}`);
  return yield* grade(at, { case: name, side, n, model, started, seconds: ran.seconds, exit: ran.exit, sandbox: boxed, late: ran.late, lost: ran.late ? null : lost });
});

const report = (r: RunFacts) => Console.log(`${r.result.toUpperCase()} ${r.case} ${r.side} ${r.n}${r.why ? `: ${r.why.replace(/\s+/g, " ").slice(0, 300)}` : ""}`);

const recheckAll = Effect.fnUntraced(function* (cases: ReadonlyArray<string>, sides: ReadonlyArray<string>) {
  const { root, prices } = yield* Setup;
  for (const name of cases) yield* proveCheck(name);
  for (const { facts, at } of yield* readRuns(root, prices)) {
    if (facts === null || !cases.includes(facts.case) || !sides.includes(facts.side)) continue;
    const { result: _result, why: _why, ...ran } = facts;
    yield* report(yield* grade(at, ran));
  }
});

const runAll = Effect.fnUntraced(function* (cases: ReadonlyArray<string>, sides: ReadonlyArray<string>, budget: number, times: number) {
  const { root, prices, boxed } = yield* Setup;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const before = yield* readRuns(root, prices);
  const broken = before.find((r) => r.result === "broken");
  if (broken !== undefined) return yield* stop(`${broken.at} is broken: ${broken.why}. Fix the cause and delete that folder first, or use --recheck when the check was at fault.`, 1);

  // Sides take turns to go first.
  const turns = Array.from({ length: times }, (_, i) => cases.flatMap((name) => sides.map((_side, j) => ({ name, side: sides[(i + j) % sides.length] ?? "", n: i + 1 })))).flat();
  const todo = turns.filter((t) => !before.some((r) => r.case === t.name && r.side === t.side && r.n === t.n));
  const judged = yield* Effect.filter(cases, (name) => fs.exists(path.join(root, "cases", name, "judge.md")));
  for (const dir of [...sides.map((side) => path.join(root, "sides", side)), ...(judged.length > 0 ? [path.join(root, "judge")] : [])]) {
    yield* need(path.join(dir, "run.sh"));
    yield* needs(root, dir);
  }
  yield* Console.log(`${todo.length} runs to do, ${turns.length - todo.length} already there, budget $${budget}${boxed ? "" : ", NO SANDBOX"}`);
  for (const name of new Set(todo.map((t) => t.name))) yield* proveCheck(name);

  const soFar = Effect.map(readRuns(root, prices), spent);
  for (const { name, side, n } of todo) {
    const { usd } = yield* soFar;
    if (usd >= budget) return yield* stop(`STOP $${usd.toFixed(2)} of $${budget} is spent. Ask before you raise the budget.`, 3);
    const run = yield* runOne(name, side, n);
    yield* report(run);
    if (run.result === "broken") return yield* stop(`STOP that run says nothing about either side. Fix the cause, delete ${path.join(root, "runs", name, side, String(n))} and run this again.`, 1);
  }
  const total = yield* soFar;
  yield* Console.log(`spent $${total.usd.toFixed(2)} of $${budget}${total.unknown > 0 ? `, and ${total.unknown} runs whose cost is unknown and not in that` : ""}`);
  if (total.usd > budget) yield* Console.log("OVER the budget: say so in the report.");
});

const positive = Schema.Finite.check(Schema.isGreaterThan(0));
const run = Command.make(
  "run",
  {
    eval: Argument.String("eval").pipe(Argument.withDescription("The eval folder")),
    budget: Flag.Finite("budget").pipe(Flag.withSchema(positive), Flag.optional, Flag.withDescription("The most to spend, in US dollars")),
    times: Flag.Int("times").pipe(Flag.withSchema(positive), Flag.withDefault(1), Flag.withDescription("Runs of each case on each side")),
    case: Flag.String("case").pipe(Flag.optional, Flag.withDescription("Only this case")),
    side: Flag.String("side").pipe(Flag.optional, Flag.withDescription("Only this side")),
    timeout: Flag.Finite("timeout").pipe(Flag.withSchema(positive), Flag.withDefault(20), Flag.withDescription("Minutes one run may take")),
    recheck: Flag.Boolean("recheck").pipe(Flag.withDefault(false), Flag.withDescription("Grade the runs already there again")),
    noSandbox: Flag.Boolean("no-sandbox").pipe(Flag.withDefault(false), Flag.withDescription("Run without a sandbox, on a machine you can throw away")),
    allowTmpfs: Flag.Boolean("allow-tmpfs").pipe(Flag.withDefault(false), Flag.withDescription("Keep runs in memory")),
  },
  Effect.fnUntraced(function* (args) {
    const fs = yield* FileSystem.FileSystem;
    const boxed = !args.noSandbox;
    if (Option.isNone(args.budget) && !args.recheck) return yield* stop("say the most to spend: --budget <usd>, or --recheck to only grade again");
    if (!(yield* fs.exists(args.eval))) return yield* stop(`${args.eval} doesn't exist`);
    const root = yield* fs.realPath(args.eval);
    if (boxed && (yield* capture("bwrap", ["--ro-bind", "/", "/", "--unshare-pid", "--dev", "/dev", "--proc", "/proc", "true"])).code !== 0) {
      return yield* stop("no working bubblewrap (bwrap) here. Run this on Linux with bubblewrap installed, or pass --no-sandbox on a machine you can throw away.");
    }
    if (!args.allowTmpfs && (yield* capture("stat", ["-f", "-c", "%T", root])).out.trim() === "tmpfs") {
      return yield* stop(`${root} is in memory (tmpfs), and copies of large folders fill it. Move the eval to a disk, such as ~/.cache.`);
    }
    const setup = Setup.of({
      root, boxed, minutes: args.timeout, prices: yield* loadPrices(),
      home: yield* Config.String("HOME"), searchPath: yield* Config.String("PATH"), user: (yield* capture("id", ["-un"])).out.trim(),
    });
    yield* Effect.gen(function* () {
      const cases = yield* names("cases", args.case);
      const sides = yield* names("sides", args.side);
      yield* Option.isNone(args.budget) || args.recheck ? recheckAll(cases, sides) : runAll(cases, sides, args.budget.value, args.times);
    }).pipe(Effect.provideService(Setup, setup));
  }),
).pipe(Command.withDescription("Run the cases of an eval, one at a time, each in its own sandbox"));

if (import.meta.main) main(Command.run(run, { version: "0.1.0" }));
