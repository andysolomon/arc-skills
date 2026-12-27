#!/usr/bin/env node
// A narrated film from Mermaid charts and one storyboard. Each step prints what to look at.
//
//   node film.ts charts <film-dir>    draw the charts, check the storyboard      -> out/charts/
//   node film.ts voice  <film-dir>    record the narration, find every word      -> .work/voice.wav
//   node film.ts build  <film-dir>    time the scenes, mix the sound             -> .work/hf/
//   node film.ts check  <film-dir>    check the project, take a frame a beat     -> .work/frames/
//   node film.ts render <film-dir>    make the film and check the file           -> out/<name>.mp4
//   node film.ts on <host> <step>... <film-dir>    run steps after `charts` on another machine, over ssh
//
// `charts` needs the arc-diagram skill beside this one. The rest need ffmpeg and network access
// for the first npm install. Nothing is uploaded except to <host>.
import { createHash } from "node:crypto";
import type { NodeServices } from "@effect/platform-node";
import { Config, Console, Effect, FileSystem, Option, Path, Schema } from "effect";
import { Argument, Command } from "effect/cli";
import { ChildProcess } from "effect/process";
import { Chart, Charts, Parts, readChart } from "./lib/chart.ts";
import { ffmpeg, exec, listen, loudness, mix, quiet, record, samples, seconds, Words, type Hf, type Run } from "./lib/audio.ts";
import { die, Failure, main, parseAny, parseJson, Stop, stop, why } from "./lib/run.ts";
import { pngSize, writeProject } from "./lib/scenes.ts";
import { lint, parseSay, type Film, type RawFilm } from "./lib/storyboard.ts";
import { align, quietest, schedule, voiced } from "./lib/timing.ts";

const STEPS = ["voice", "build", "check", "render"];

/** A storyboard that has been read, with the film's folder and its work folder. */
type Loaded = Film & { dir: string; w: string };

const skillDir = Effect.map(Path.Path, (path) => path.resolve(import.meta.dirname, ".."));
const save = Effect.fnUntraced(function* (file: string, value: unknown) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.writeFileString(file, JSON.stringify(value, null, 1) + "\n");
});
const readJson = <A, I>(schema: Schema.Codec<A, I>, file: string) => Effect.flatMap(Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(file)), parseJson(schema));
const need = Effect.fnUntraced(function* (file: string, step: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return (yield* fs.exists(file)) ? file : yield* die(`${path.relative(process.cwd(), file)} is missing: run \`${step}\` first`);
});

/** Runs the renderer's own command line, installing what it needs the first time. */
const hf: Hf = Effect.fnUntraced(function* (argv: ReadonlyArray<string>, opts: Run = {}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const skill = yield* skillDir;
  const bin = path.join(skill, "node_modules/.bin/hyperframes");
  if (!(yield* fs.exists(bin))) { yield* Console.log("installing the renderer (once)"); yield* quiet("npm", ["ci", "--no-audit", "--no-fund"], { cwd: skill }); }
  const env: Record<string, string> = { HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1" };
  if (argv[0] === "tts" && Option.isNone(yield* Config.option(Config.String("HYPERFRAMES_PYTHON")))) {
    env["HYPERFRAMES_PYTHON"] = path.join(skill, ".venv/bin/python");
    if (!(yield* fs.exists(env["HYPERFRAMES_PYTHON"]))) {
      yield* Console.log("installing the Kokoro voice (once)");
      yield* quiet("uv", ["venv", "-q", "--python", "3.12", path.join(skill, ".venv")]);
      yield* quiet("uv", ["pip", "install", "-q", "--python", env["HYPERFRAMES_PYTHON"], "kokoro-onnx==0.5.0", "soundfile==0.13.1"]);
    }
  }
  return yield* quiet(bin, argv, { ...opts, env: { ...env, ...opts.env } });
});

/** A schema says only that text isn't JSON. Node's own words for where it breaks are the ones a person can use. */
const jsonFault = (text: string): string | null => { try { JSON.parse(text); return null; } catch (e) { return why(e); } };

const load = Effect.fnUntraced(function* (dir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(dir, "storyboard.json");
  const film = yield* fs.readFileString(file).pipe(
    Effect.flatMap((text) => parseAny(text).pipe(Effect.mapError((e) => jsonFault(text) ?? why(e)))),
    Effect.catch((e) => die(`${file}: ${why(e)}`)),
  );
  const w = path.join(dir, ".work");
  yield* fs.makeDirectory(path.join(dir, "out"), { recursive: true });
  yield* fs.makeDirectory(w, { recursive: true });
  // What is in the file is for `lint` to say; it is only here that a film is taken for a Film.
  return Object.assign(film as object, { dir, w }) as Loaded;
});

const report = Effect.fnUntraced(function* (film: Loaded, charts: Readonly<Record<string, Chart>>) {
  const path = yield* Path.Path;
  const { dir, w: _w, ...own } = film;
  const sizes = new Map<string, { w: number; h: number } | null>();
  for (const s of Array.isArray(own.scenes) ? own.scenes : []) for (const b of s.beats ?? []) if (typeof b.shot === "string" && !sizes.has(b.shot)) sizes.set(b.shot, yield* pngSize(path.join(dir, b.shot)));
  const { errors, warnings } = lint(own as RawFilm, charts, (f) => sizes.get(f) ?? null);
  for (const x of warnings) yield* Console.log(`warning  ${x}`);
  if (errors.length) return yield* die(...errors.map((e) => `error    ${e}`), `${errors.length} to fix in storyboard.json`);
});

const Drawn = Schema.Struct({ diagramType: Schema.String, fallbackReason: Schema.NullOr(Schema.String), warnings: Schema.Array(Schema.String) });
const VoiceLog = Schema.Struct({ key: Schema.optionalKey(Schema.String), heard: Words });
const Plan = Schema.Struct({
  total: Schema.Number,
  scenes: Schema.Array(Schema.Struct({ id: Schema.String, start: Schema.Number, dur: Schema.Number, beats: Schema.Array(Schema.NullOr(Schema.Number)), pull: Schema.NullOr(Schema.Number) })),
});
const Probe = Schema.Struct({
  streams: Schema.Array(Schema.Struct({ codec_type: Schema.optionalKey(Schema.String), width: Schema.optionalKey(Schema.Number), height: Schema.optionalKey(Schema.Number) })),
  format: Schema.Struct({ duration: Schema.Union([Schema.String, Schema.Number]), size: Schema.Union([Schema.String, Schema.Number]) }),
});

const steps: Record<string, (film: Loaded) => Effect.Effect<void, unknown, NodeServices.NodeServices>> = {
  charts: Effect.fnUntraced(function* (film) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const skill = yield* skillDir;
    const arc = path.resolve(skill, "../arc-diagram");
    if (!(yield* fs.exists(path.join(arc, "src/cli.ts")))) return yield* die(`the arc-diagram skill isn't installed at ${arc}`);
    if (!(yield* fs.exists(path.join(arc, "node_modules")))) yield* quiet("npm", ["ci", "--no-audit", "--no-fund"], { cwd: arc });
    const theme = film.theme ?? "arc", mode = film.mode ?? "dark", charts: Record<string, Chart> = {}, out = path.join(film.dir, "out/charts");
    for (const file of new Set((film.scenes ?? []).map((s) => s.chart).filter((c): c is string => Boolean(c)))) {
      const src = path.resolve(film.dir, file);
      if (!(yield* fs.exists(src))) continue; // the storyboard check names it
      const name = path.basename(file, ".mmd"), work = path.join(film.w, "charts");
      const draw = Effect.fnUntraced(function* (...more: ReadonlyArray<string>) {
        const r = yield* exec(process.execPath, ["src/cli.ts", "render", src, "--name", name, "--theme", theme, "--mode", mode, ...more], { cwd: arc }).pipe(Effect.orElseSucceed(() => ({ out: "", err: "", code: -1 })));
        if (r.code !== 0) return yield* die(`${file}: ${(r.err.trim() || r.out.trim()).split("\n").slice(0, 12).join("\n")}`);
        return r.out;
      });
      const drawn = yield* parseJson(Drawn)(yield* draw("--out-dir", work, "--formats", "svg,parts.json", "--engine", "curated", "--no-legend", "--fonts", "system", "--json"));
      if (drawn.fallbackReason) return yield* die(`${file}: a ${drawn.diagramType} can't be filmed as it is: ${drawn.fallbackReason}`);
      charts[file] = readChart(yield* fs.readFileString(path.join(work, `${name}.svg`)), yield* readJson(Parts, path.join(work, `${name}.parts.json`)));
      for (const x of drawn.warnings) yield* Console.log(`warning  ${file}: ${x}`);
      yield* draw("--out-dir", out, "--formats", "svg,png,html");
    }
    yield* report(film, charts);
    yield* save(path.join(film.w, "charts.json"), charts);
    yield* fs.copy(path.join(arc, "assets/fonts"), path.join(film.w, "fonts"), { overwrite: true });
    yield* Console.log(`charts   ${Object.keys(charts).length} drawn in out/charts; look at each PNG`);
  }),

  voice: Effect.fnUntraced(function* (film) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = film.scenes.map((s) => parseSay(s.say).text).join("\n\n"), out = path.join(film.w, "voice.wav"), log = path.join(film.w, "voice.json");
    const take = film.voice.startsWith("file:") ? yield* fs.readFile(path.resolve(film.dir, film.voice.slice(5))) : "";
    const key = createHash("sha256").update(film.voice).update(text).update(take).digest("hex");
    if (!((yield* fs.exists(log)) && (yield* fs.exists(out)) && (yield* readJson(VoiceLog, log)).key === key)) {
      yield* fs.writeFileString(path.join(film.w, "narration.txt"), text + "\n");
      yield* record({ voice: film.voice, textFile: path.join(film.w, "narration.txt"), out, dir: film.dir, hf });
      yield* save(log, { key, heard: yield* listen(out, film.w, hf) });
    }
    const script = film.scenes.flatMap((s) => parseSay(s.say).words), { matched, missed } = align(script, (yield* readJson(VoiceLog, log)).heard);
    yield* Console.log(`voice    ${(yield* seconds(out)).toFixed(1)} s, ${script.length} words, ${(matched * 100).toFixed(0)}% heard back${missed.length ? `; not heard: ${missed.slice(0, 12).join(" ")}` : ""}`);
    if (matched < 0.85) return yield* die("the recording doesn't say the script: listen to .work/voice.wav, then respell what it got wrong or change the voice");
  }),

  build: Effect.fnUntraced(function* (film) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const skill = yield* skillDir;
    const charts = yield* readJson(Charts, yield* need(path.join(film.w, "charts.json"), "charts")), { heard } = yield* readJson(VoiceLog, yield* need(path.join(film.w, "voice.json"), "voice"));
    yield* report(film, charts);
    const voiceFile = path.join(film.w, "voice.wav"), { rate, data } = yield* samples(voiceFile), length = data.length / rate;
    const said = film.scenes.map((s) => parseSay(s.say)), { times: all } = align(said.flatMap((s) => s.words), heard);
    let k = 0; const times = said.map((s) => all.slice(k, (k += s.words.length)));
    const cuts = [0, ...times.slice(1).map((t, i) => quietest(data, rate, Math.max(times[i]!.at(-1)!.start + 0.1, times[i]!.at(-1)!.end - 0.35), t[0]!.start + 0.35)), length];
    const { plan, total, warnings } = schedule(film.scenes.map((s, i) => {
      const [from, to] = voiced(data, rate, cuts[i]!, cuts[i + 1]!), parts = s.beats ?? s.lines;
      return { id: s.id, chart: s.chart, from, to, marks: parts.map((_, n) => (said[i]!.marks[n + 1] === undefined ? null : times[i]![said[i]!.marks[n + 1]!]!.start)) };
    }), film.tempo ?? 1);
    for (const x of warnings) yield* Console.log(`warning  ${x}`);
    const dir = path.join(film.w, "hf");
    yield* fs.remove(path.join(dir, "compositions"), { recursive: true, force: true });
    yield* fs.makeDirectory(path.join(dir, "assets"), { recursive: true });
    const out = path.join(dir, "assets/mix.wav");
    yield* mix({ voiceFile, plan, total, tempo: film.tempo ?? 1, music: film.music ?? "none", dir: film.dir, workDir: film.w, out });
    yield* hf(["--version"]);
    yield* writeProject({ film, filmDir: film.dir, charts, plan, total, times, dir, fonts: path.join(film.w, "fonts"), gsap: path.join(skill, "node_modules/gsap/dist/gsap.min.js"), mix: yield* seconds(out) });
    yield* save(path.join(film.w, "plan.json"), { total, scenes: plan.map(({ id, start, dur, beats, pull }) => ({ id, start, dur, beats, pull })) });
    yield* Console.log(`build    ${total.toFixed(1)} s: ${plan.map((s) => `${s.id} ${s.start.toFixed(1)}`).join(", ")}`);
  }),

  check: Effect.fnUntraced(function* (film) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = path.join(film.w, "hf"), { scenes, total } = yield* readJson(Plan, yield* need(path.join(film.w, "plan.json"), "build"));
    const found = yield* parseAny(yield* hf(["check", "--json"], { cwd: dir, verdict: true }));
    yield* save(path.join(film.w, "check.json"), found);
    // The renderer's check says its findings per file; only the ones marked as errors count.
    type Finding = { severity?: string; time?: unknown; code?: unknown; selector?: unknown; message?: unknown };
    const errors = (Object.values(found as object) as ReadonlyArray<{ findings?: ReadonlyArray<Finding> } | null>).flatMap((v) => v?.findings ?? []).filter((f) => f.severity === "error");
    const at = [0, ...scenes.flatMap((s) => [...s.beats.map((t, i) => s.start + Math.min((t ?? 0) + 0.8, (s.beats[i + 1] ?? Infinity) - 0.35)), ...(s.pull ? [s.start + s.pull + 1.1] : [])]), total - 0.3].map((t) => t.toFixed(2));
    const frames = path.join(film.w, "frames");
    yield* fs.remove(frames, { recursive: true, force: true });
    yield* hf(["snapshot", "--at", [...new Set(at)].join(","), "--no-end", "--output", frames], { cwd: dir });
    yield* Console.log(`check    ${errors.length || "no"} errors; ${at.length} frames, one a beat. Look at ${(yield* fs.readDirectory(frames)).filter((f) => f.startsWith("contact")).map((f) => `.work/frames/${f}`).join(", ")}`);
    if (errors.length) return yield* die(...errors.map((e) => `error    at ${e.time ?? "?"} s, ${e.code} ${e.selector ?? ""}: ${e.message}`));
  }),

  render: Effect.fnUntraced(function* (film) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = path.join(film.w, "hf"), out = path.join(film.dir, "out", `${film.name}.mp4`), { total } = yield* readJson(Plan, yield* need(path.join(film.w, "plan.json"), "build"));
    yield* hf(["render", "--output", out, "--quality", "delivery", "--quiet"], { cwd: dir });
    const v = yield* parseJson(Probe)(yield* quiet("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", out])), pic = v.streams.find((s) => s.codec_type === "video"), snd = v.streams.find((s) => s.codec_type === "audio");
    const { matched, missed } = align(film.scenes.flatMap((s) => parseSay(s.say).words), yield* listen(out, film.w, hf)), loud = yield* loudness(out);
    const frames = path.join(film.w, "frames");
    yield* fs.makeDirectory(frames, { recursive: true });
    yield* ffmpeg("-i", out, "-vf", `fps=15/${v.format.duration},scale=640:-1,tile=3x5`, "-frames:v", "1", path.join(frames, "film.jpg"));
    const wrong = ([[pic?.width === 1920 && pic?.height === 1080, "not 1920x1080"], [Boolean(snd), "no sound"], [Math.abs(Number(v.format.duration) - total) < 0.2, `${v.format.duration} s long, planned ${total}`], [matched >= 0.85, `only ${(matched * 100).toFixed(0)}% of the script can be heard over the mix: ${missed.join(" ")}`], [Math.abs(loud.lufs + 14) < 2, `${loud.lufs} LUFS, not near -14`]] as const).filter(([ok]) => !ok).map(([, why]) => `error    ${why}`);
    yield* Console.log(`render   out/${film.name}.mp4: ${Number(v.format.duration).toFixed(1)} s, ${(Number(v.format.size) / 1e6).toFixed(1)} MB, ${loud.lufs} LUFS, peak ${loud.peak} dB, ${(matched * 100).toFixed(0)}% of the script heard back. Look at .work/frames/film.jpg`);
    if (wrong.length) return yield* die(...wrong);
  }),
};

/** Runs a step, and says what any failure inside it was as `error    <what>`. A Stop is the step's own way of ending. */
const guarded = <A, R>(step: Effect.Effect<A, unknown, R>) =>
  step.pipe(
    Effect.catch((e) => (e instanceof Stop ? Effect.fail(e) : stop(`error    ${e instanceof Failure ? e.message : why(e)}`))),
    Effect.catchDefect((d) => stop(`error    ${why(d)}`)),
  );

/** Runs a program with this one's own input and output, and fails when it exits with anything but 0. */
const inherit = (cmd: string, args: ReadonlyArray<string>) =>
  Effect.scoped(Effect.gen(function* () {
    const child = yield* ChildProcess.make(cmd, [...args], { stdin: "inherit", stdout: "inherit", stderr: "inherit" });
    if (Number(yield* child.exitCode) !== 0) return yield* stop(`Command failed: ${cmd} ${args.join(" ")}`);
  }));

const remote = Effect.fnUntraced(function* (words: ReadonlyArray<string>) {
  const path = yield* Path.Path;
  const skill = yield* skillDir;
  const [host = "", ...rest] = words, dir = path.resolve(rest.pop() ?? "."), todo = rest;
  if (!todo.length || todo.some((s) => !STEPS.includes(s))) return yield* die(`usage: film.ts on <host> <${STEPS.join("|")}>... <film-dir>`);
  yield* need(path.join(dir, ".work/charts.json"), "charts");
  const base = ".cache/arc-diagram-content", there = `${base}/films/${path.basename(dir)}`;
  if (!/^[\w.-]+$/.test(path.basename(dir))) return yield* die("the film's folder name has characters a remote shell would read; rename it");
  yield* inherit("ssh", ["-o", "BatchMode=yes", host, `mkdir -p ${base}/skill ${there}`]);
  yield* inherit("rsync", ["-a", "--exclude", "node_modules", "--exclude", ".venv", "--exclude", "example", `${skill}/`, `${host}:${base}/skill/`]);
  yield* inherit("rsync", ["-a", "--exclude", ".work/hf", `${dir}/`, `${host}:${there}/`]);
  // The scripts import effect before they do anything, so the packages come first on the other machine.
  const install = `[ -d ${base}/skill/node_modules/effect ] || (cd ${base}/skill && npm ci --no-audit --no-fund > /dev/null) || exit 1`;
  const failed = yield* inherit("ssh", ["-o", "BatchMode=yes", "-o", "ServerAliveInterval=30", host, `export PATH=/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH; ${install}; for s in ${todo.join(" ")}; do node ${base}/skill/scripts/film.ts $s ${there} || exit 1; done`]).pipe(Effect.match({ onFailure: () => true, onSuccess: () => false }));
  yield* inherit("rsync", ["-a", "--exclude", ".hyperframes", `${host}:${there}/.work`, `${host}:${there}/out`, `${dir}/`]);
  yield* Console.log(`on ${host}  copied back to ${dir}`);
  if (failed) return yield* stop("", 1);
});

const local = Effect.fnUntraced(function* (words: ReadonlyArray<string>) {
  const path = yield* Path.Path;
  const dir = path.resolve(words.at(-1) ?? "."), todo = words.slice(0, -1);
  // The way the first version looked a step up: a name that is on every object, such as `toString`, passes and does nothing.
  if (!todo.length || todo.some((s) => !steps[s])) return yield* die("usage: film.ts <charts|voice|build|check|render>... <film-dir>", "       film.ts on <host> <voice|build|check|render>... <film-dir>");
  const film = yield* load(dir);
  yield* guarded(Effect.gen(function* () {
    for (const s of todo) { const done = steps[s]!(film); if (Effect.isEffect(done)) yield* done; }
  }));
});

const on = Command.make("on", { words: Argument.String("args").pipe(Argument.variadic()) }, ({ words }) => remote(words)).pipe(
  Command.withDescription("Run steps after `charts` on another machine, over ssh"),
);
const film = Command.make("film", { words: Argument.String("args").pipe(Argument.variadic()) }, ({ words }) => local(words)).pipe(
  Command.withSubcommands([on]),
  Command.withDescription("A narrated film from Mermaid charts and one storyboard: film <charts|voice|build|check|render>... <film-dir>"),
);

if (import.meta.main) main(Command.run(film, { version: "0.1.0" }));
