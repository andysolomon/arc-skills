/**
 * Tests run.ts and tally.ts with saved logs. No model, no network. The sandbox tests need bubblewrap,
 * and NO_BWRAP=1 runs the others without it.
 *
 *   bash arc-eval/tests/test-eval.sh
 */
import { test } from "node:test";
import { NodeServices } from "@effect/platform-node";
import { Config, Effect, FileSystem, Option, Path } from "effect";
import { equals, includes, isFalse, isNull, isTrue, match, notEquals, notMatch, closeTo } from "effect/testing/Assert";
import { capture, readText, skillFolder } from "../scripts/lib.ts";
import { loadPrices, price, readLog, type Use } from "../scripts/logs.ts";
import { reportPage } from "../scripts/report.ts";
import { readRuns, table } from "../scripts/tally.ts";

const live = <A, E>(body: Effect.Effect<A, E, NodeServices.NodeServices>) => Effect.runPromise(Effect.provide(body, NodeServices.layer));
const it = <A, E>(name: string, body: () => Effect.Effect<A, E, NodeServices.NodeServices | import("effect").Scope.Scope>, skip: string | false = false) =>
  test(name, { skip }, () => live(Effect.scoped(Effect.suspend(body))).then(() => undefined));

const skill = await live(skillFolder);
const prices = await live(loadPrices());
const noBwrap = await live(Config.option(Config.String("NO_BWRAP")));
const boxed = Option.isNone(noBwrap) && (await live(capture("bwrap", ["--ro-bind", "/", "/", "--unshare-pid", "--dev", "/dev", "--proc", "/proc", "true"]))).code === 0;
const onlyBoxed = boxed ? false : "no working bubblewrap here";

const log = (name: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(`${skill}/tests/logs/${name}`));
const near = (actual: number | null, expected: number) => closeTo(actual ?? NaN, expected, 1e-12);
const says = (name: string) => Effect.map(log(name), (text) => `cat <<'LOG'\n${text}\nLOG\n`);
type Json = { readonly [key: string]: any };
const jsonLines = (text: string): ReadonlyArray<Json> => text.trim().split("\n").map((l) => JSON.parse(l));

type Files = Readonly<Record<string, string>>;
const write = Effect.fnUntraced(function* (at: string, files: Files) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const [file, body] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(path.join(at, file)), { recursive: true });
    yield* fs.writeFileString(path.join(at, file), body);
  }
});
const make = Effect.fnUntraced(function* (files: Files) {
  const fs = yield* FileSystem.FileSystem;
  const at = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "arc-eval-" }));
  yield* write(at, files);
  return at;
});
const node = (script: string, ...args: ReadonlyArray<string>) => Effect.map(capture(process.execPath, [`${skill}/scripts/${script}`, ...args]), (r) => ({ code: r.code, out: r.out + r.err }));
const run = (at: string, ...more: ReadonlyArray<string>) => node("run.ts", at, "--allow-tmpfs", ...(boxed ? [] : ["--no-sandbox"]), ...more);
const text = (...at: ReadonlyArray<string>) => Effect.map(readText(at.join("/")), (t) => t ?? "");

// Side `good` writes the answer, `bad` writes a wrong one. Both print a real saved log.
const base = Effect.gen(function* () {
  return {
    "sides/good/run.sh": `echo "$PROMPT with $MODEL" > answer.txt\n${yield* says("claude-code.jsonl")}`, "sides/good/model": "claude-haiku-5-5\n", "sides/good/files/.agent/rule.md": "be good\n", "sides/good/files/AGENTS.md": "the rule on trial\n",
    "sides/bad/run.sh": `echo no > answer.txt\n${yield* says("pi.jsonl")}`, "sides/bad/model": "gpt-6-luna\n",
    "cases/greet/prompt.md": "say hello\n", "cases/greet/files/start.txt": "start\n", "cases/greet/files/AGENTS.md": "the usual rules\n",
    "cases/greet/check.sh": 'grep -q "say hello with claude-haiku-5-5" answer.txt && test -s "$REPLY" && test -s "$LOG" && test -f "$CASE/prompt.md" && grep -q "^+say hello" "$DIFF"\n',
  };
});

it("Claude Code: tokens by model, and our price is the list price the tool reports", Effect.fnUntraced(function* () {
  const saved = yield* log("claude-code.jsonl");
  const r = readLog(saved, { prices });
  equals(r.tool, "claude-code"); isNull(r.error); equals(r.reply, "hello-42");
  equals(r.uses.map((u) => [u.model, u.input, u.output, u.cacheRead, u.cacheWrite, u.cacheWriteLong]), [["claude-haiku-5-5", 1216, 99, 35143, 0, 35257]]);
  near(r.usd, jsonLines(saved).at(-1)?.["total_cost_usd"]);
}));
it("Claude Code: a resumed session costs only what it added", Effect.fnUntraced(function* () {
  const [first, resumed] = [yield* log("claude-code-base.jsonl"), yield* log("claude-code-resumed.jsonl")];
  near(readLog(resumed, { prices }).usd, 0.00042187);
  // An older log has only the total of the whole session, so the base is taken off.
  const old = (saved: string) => saved.replaceAll('"model_usage_since_last_result"', '"unused"');
  near(readLog(old(resumed), { prices }).usd, 0.00218858);
  near(readLog(old(resumed), { base: old(first), prices }).usd, 0.00042187);
}));
it("Codex: cached and written tokens come out of the input, and the model is the one asked for", Effect.fnUntraced(function* () {
  const saved = yield* log("codex.jsonl");
  const r = readLog(saved, { asked: "gpt-6-luna", prices });
  const [use] = r.uses;
  isTrue(use !== undefined);
  equals(r.tool, "codex"); equals(r.reply, "hello-42"); equals(use.model, "gpt-6-luna");
  equals(use.input + use.cacheRead + use.cacheWrite, jsonLines(saved).at(-1)?.["usage"].input_tokens);
  near(r.usd, (use.input * 0.1 + use.cacheWrite * 0.125 + use.cacheRead * 0.01 + use.output * 0.5) / 1e6);
  match(readLog(saved, { prices }).why ?? "", /names no model/);
  // A forked session reports the whole thread: 45,828 tokens in, of which the first session had 29,428.
  const [forked] = readLog(yield* log("codex-resumed.jsonl"), { asked: "gpt-6-luna", base: saved, prices }).uses;
  equals((forked?.input ?? 0) + (forked?.cacheRead ?? 0), 45828 - 29428); equals(forked?.output, 5);
}));
it("Pi: tokens add up over the messages, and our price is the one Pi works out", Effect.fnUntraced(function* () {
  const saved = yield* log("pi.jsonl");
  const r = readLog(saved, { prices });
  const said = jsonLines(saved).filter((e) => e["type"] === "message_end");
  equals(r.tool, "pi"); equals(r.uses.map((u) => u.model), ["openai-codex/gpt-6-luna"]); equals(r.reply, "hello-42");
  equals(said.length, 2); near(r.usd, said.reduce((sum, e) => sum + e["message"].usage.cost.total, 0));
}));
it("a limit that was hit is an error, even when the tool exits 0", Effect.fnUntraced(function* () {
  for (const name of ["pi-limit.jsonl", "codex-limit.jsonl"]) match(readLog(yield* log(name), { prices }).error ?? "", /usage limit/);
}));
it("a log that changed its shape is an error, not a lower cost", Effect.fnUntraced(function* () {
  const r = readLog((yield* log("pi.jsonl")).replace('"cacheRead":12856', '"cacheHit":12856'), { prices });
  isNull(r.usd); match(r.error ?? "", /shape its adapter doesn't know.*cacheRead/);
}));
it("what nobody can price is unknown, never a guess", () => Effect.sync(() => {
  const use: Use = { model: "claude-haiku-5-5", input: 1e6, output: 0, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0, maxPrompt: 50_000, listCost: null };
  equals(price(use, prices), { usd: 0.1, floor: false });
  match(price({ ...use, model: "new-model" }, prices).why ?? "", /no price for new-model/);
  match(price({ ...use, maxPrompt: 150_000 }, prices).why ?? "", /over 100000 tokens/);
  equals(price({ ...use, maxPrompt: 150_000, listCost: 0.5 }, prices).usd, 0.5);
  equals(price({ ...use, maxPrompt: null }, prices), { usd: 0.1, floor: true });
  match(price({ ...use, model: "glm-5.3", cacheWrite: 5 }, prices).why ?? "", /no cacheWrite price/);
  const plain = readLog("plain words", { prices });
  isNull(plain.usd); equals(plain.reply, "plain words");
}));

it("a run is checked, counted and cleaned up, and a second call has nothing left to do", Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const at = yield* make(yield* base);
  const r = yield* run(at, "--budget", "1", "--times", "2");
  equals(r.code, 0, r.out); match(r.out, /PASS greet good 1/); match(r.out, /FAIL greet bad 2/);
  const all = table(yield* readRuns(at, prices));
  isFalse(all.bad); equals(all.rows.map((cells) => cells[3]), ["0 of 2", "2 of 2"]); equals(all.rows[0]?.[5], "none passed");
  const one = `${at}/runs/greet/good/1`;
  equals((yield* fs.readDirectory(`${one}/work`)).toSorted(), ["AGENTS.md", "answer.txt", "start.txt"]); // no .git, and none of the side's own files
  equals(yield* text(one, "work/AGENTS.md"), "the usual rules\n");
  match(yield* text(one, "changes.diff"), /\+say hello with claude-haiku-5-5/); isFalse(yield* fs.exists(`${one}/scratch`));
  match((yield* run(at, "--budget", "1", "--times", "2")).out, /0 runs to do, 4 already there/);
}));
it("a tool that gave up breaks the run and stops the rest", Effect.fnUntraced(function* () {
  const at = yield* make({ ...(yield* base), "sides/bad/run.sh": yield* says("pi-limit.jsonl") });
  const r = yield* run(at, "--budget", "1");
  equals(r.code, 1); match(r.out, /BROKEN greet bad 1.*usage limit/); notMatch(r.out, /greet good/);
  isTrue(table(yield* readRuns(at, prices)).bad); match((yield* run(at, "--budget", "1")).out, /is broken/);
}));
it("a check works on a copy, and can be changed and run again without the model", Effect.fnUntraced(function* () {
  const files = yield* base;
  const at = yield* make({ ...files, "cases/greet/check.sh": "grep -q nothing answer.txt; got=$?; echo spoiled > answer.txt; exit $got\n" });
  match((yield* run(at, "--budget", "1", "--side", "good")).out, /FAIL greet good/); match(yield* text(at, "runs/greet/good/1/work/answer.txt"), /say hello/);
  yield* write(at, { "cases/greet/check.sh": files["cases/greet/check.sh"] });
  match((yield* run(at, "--recheck")).out, /PASS greet good 1/); equals((yield* readRuns(at, prices))[0]?.result, "pass");
}));
it("a check that can not fail, or does not run, is refused before any run", Effect.fnUntraced(function* () {
  const files = yield* base;
  match((yield* run(yield* make({ ...files, "cases/greet/check.sh": "test -f start.txt\n" }), "--budget", "1")).out, /passes on the untouched files/);
  match((yield* run(yield* make({ ...files, "cases/greet/check.sh": "no-such-tool\n" }), "--budget", "1")).out, /did not run \(exit 127\)/);
}));
it("it stops when the budget is spent, and needs one", Effect.fnUntraced(function* () {
  const at = yield* make(yield* base);
  const r = yield* run(at, "--budget", "0.0001", "--times", "3");
  equals(r.code, 3); match(r.out, /STOP \$0.0\d of \$0.0001/);
  const none = yield* run(at);
  equals(none.code, 2); match(none.out, /--budget <usd>/); notEquals((yield* run(at, "--budget", "0")).code, 0);
  isFalse(table(yield* readRuns(at, prices)).bad);
}));
it("the judge decides after the check, and may not be on trial", Effect.fnUntraced(function* () {
  const said = yield* says("claude-code.jsonl");
  const files = {
    ...(yield* base), "cases/greet/judge.md": "Is it kind?", "judge/model": "claude-haiku-5-5",
    "judge/run.sh": `test -f work/answer.txt && test ! -e work/.agent && test -s reply.txt || exit 1\n${said.replaceAll("hello-42", "It reads well.\\nFAIL")}`,
  };
  const at = yield* make(files);
  match((yield* run(at, "--budget", "1", "--side", "good")).out, /FAIL greet good 1.*judge: It reads well/);
  match(table(yield* readRuns(at, prices)).notes.join("\n"), /WARN the judge claude-haiku-5-5 is also on trial/);
  match((yield* run(yield* make({ ...files, "judge/run.sh": said }), "--budget", "1", "--side", "good")).out, /the judge gave no verdict/);
}));
it("uneven sides are called out, in the table and on the page", Effect.fnUntraced(function* () {
  const at = yield* make(yield* base);
  yield* run(at, "--budget", "1"); yield* run(at, "--budget", "1", "--times", "2", "--side", "good");
  const r = yield* node("tally.ts", at, "--html", `${at}/page.html`);
  equals(r.code, 1); match(r.out, /UNEVEN/); match(r.out, /\| greet \| good \| claude-haiku-5-5 \| 2 of 2 \|/);
  match(yield* text(at, "page.html"), /<li class="alarm">UNEVEN/);
}));
it("the page shows what the runs say as text, and loads nothing", Effect.fnUntraced(function* () {
  const page = yield* reportPage({ title: "a <b> & c", about: "about", table: { head: ["case"], rows: [["<script>x</script>"]], notes: ["fine"], bad: false } });
  includes(page, "&lt;script&gt;x&lt;/script&gt;"); includes(page, "a &lt;b&gt; &amp; c"); notMatch(page, /<script|<!--|src=|href=|url\(/);
}));

it("the sandbox hides the home folder, the eval, the side and a check's network, and shows what `needs` names", Effect.fnUntraced(function* () {
  const at = yield* make({
    ...(yield* base), secret: "x", "sides/good/needs": "ro secret ~/.config/put-here\nenv ARC_EVAL_WORD=hi", "sides/good/secret": "mounted\n", "cases/greet/check.sh": "test -s seen.txt && test \"$(grep -c : /proc/net/dev)\" = 1\n", // a check has no network
  });
  yield* write(at, { "sides/good/run.sh": `{ pwd; ls -A ~; cat ~/.config/put-here; echo "$ARC_EVAL_WORD"; ls ${at} 2>&1; ls /run; echo x 2>/dev/null > /etc/arc-eval-test || echo read-only; } > seen.txt\n${yield* says("claude-code.jsonl")}` });
  const r = yield* run(at, "--budget", "1", "--side", "good");
  match(r.out, /PASS greet good/);
  const seen = (yield* text(at, "runs/greet/good/1/work/seen.txt")).split("\n");
  equals(seen.slice(0, 5), [`${yield* Config.String("HOME")}/work`, ".config", "work", "mounted", "hi"]);
  notMatch(seen.join(" "), /docker\.sock/); isTrue(seen.includes("read-only")); isFalse(seen.includes("cases"));
}), onlyBoxed);
it("nothing a run starts outlives it, and a slow run fails", Effect.fnUntraced(function* () {
  const files = yield* base;
  const mark = `arc-eval-${process.pid}`;
  const at = yield* make({ ...files, "sides/good/run.sh": `setsid nohup bash -c 'exec -a ${mark} sleep 300' >/dev/null 2>&1 &\nsleep 0.3\n${files["sides/good/run.sh"]}` });
  match((yield* run(at, "--budget", "1", "--side", "good")).out, /PASS greet good/);
  notEquals((yield* capture("pgrep", ["-x", "-f", `${mark} 300`])).code, 0);
  const slow = yield* make({ ...files, "sides/good/run.sh": `exec -a ${mark}-slow sleep 60\n` });
  match((yield* run(slow, "--budget", "1", "--side", "good", "--timeout", "0.02")).out, /FAIL greet good.*not done after 1 seconds/);
  notEquals((yield* capture("pgrep", ["-x", "-f", `${mark}-slow 60`])).code, 0);
}), onlyBoxed);
it("an installed skill that is a link is copied whole", Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* base;
  const at = yield* make({ ...files, "elsewhere/SKILL.md": "skill\n", "sides/good/run.sh": `test -L .agent/to-skills && cat .agent/to-skills/s/SKILL.md > got.txt\n${files["sides/good/run.sh"]}` });
  yield* fs.makeDirectory(`${at}/sides/good/files/.agent/skills`, { recursive: true });
  yield* fs.symlink(`${at}/elsewhere`, `${at}/sides/good/files/.agent/skills/s`); yield* fs.symlink("skills", `${at}/sides/good/files/.agent/to-skills`);
  match((yield* run(at, "--budget", "1", "--side", "good")).out, /PASS/);
  equals(yield* text(at, "runs/greet/good/1/work/got.txt"), "skill\n"); isFalse(yield* fs.exists(`${at}/runs/greet/good/1/work/.agent`));
}));
