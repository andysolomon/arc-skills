#!/usr/bin/env node
// A narrated film from Mermaid charts and one storyboard. Each step prints what to look at.
//
//   node film.mjs charts <film-dir>    draw the charts, check the storyboard      -> out/charts/
//   node film.mjs voice  <film-dir>    record the narration, find every word      -> .work/voice.wav
//   node film.mjs build  <film-dir>    time the scenes, mix the sound             -> .work/hf/
//   node film.mjs check  <film-dir>    check the project, take a frame a beat     -> .work/frames/
//   node film.mjs render <film-dir>    make the film and check the file           -> out/<name>.mp4
//   node film.mjs on <host> <step>... <film-dir>    run steps after `charts` on another machine, over ssh
//
// `charts` needs the arc-diagram skill beside this one. The rest need ffmpeg and network access
// for the first npm install. Nothing is uploaded except to <host>.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { readChart } from "./lib/chart.mjs";
import { lint, parseSay } from "./lib/storyboard.mjs";
import { align, quietest, schedule, voiced } from "./lib/timing.mjs";
import { pngSize, writeProject } from "./lib/scenes.mjs";
import { ffmpeg, listen, loudness, mix, quiet, record, samples, seconds } from "./lib/audio.mjs";

const SKILL = path.resolve(import.meta.dirname, "..");
const STEPS = ["voice", "build", "check", "render"];
const die = (...lines) => { console.error(lines.join("\n")); process.exit(1); };
const args = process.argv.slice(2);
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const save = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 1) + "\n");
const need = (file, step) => (fs.existsSync(file) ? file : die(`${path.relative(process.cwd(), file)} is missing: run \`${step}\` first`));

const hf = (argv, opts = {}) => {
  const bin = path.join(SKILL, "node_modules/.bin/hyperframes");
  if (!fs.existsSync(bin)) { console.log("installing the renderer (once)"); quiet("npm", ["ci", "--no-audit", "--no-fund"], { cwd: SKILL }); }
  const env = { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1" };
  if (argv[0] === "tts" && !env.HYPERFRAMES_PYTHON) {
    env.HYPERFRAMES_PYTHON = path.join(SKILL, ".venv/bin/python");
    if (!fs.existsSync(env.HYPERFRAMES_PYTHON)) { console.log("installing the Kokoro voice (once)"); quiet("uv", ["venv", "-q", "--python", "3.12", path.join(SKILL, ".venv")]); quiet("uv", ["pip", "install", "-q", "--python", env.HYPERFRAMES_PYTHON, "kokoro-onnx==0.5.0", "soundfile==0.13.1"]); }
  }
  return quiet(bin, argv, { env, ...opts });
};

function load(dir) {
  let film; try { film = read(path.join(dir, "storyboard.json")); } catch (e) { die(`${path.join(dir, "storyboard.json")}: ${e.message}`); }
  const w = path.join(dir, ".work"); fs.mkdirSync(path.join(dir, "out"), { recursive: true }); fs.mkdirSync(w, { recursive: true });
  return Object.assign(film, { dir, w });
}
function report(film, charts) {
  const { dir, w, ...own } = film;
  const { errors, warnings } = lint(own, charts, (f) => pngSize(path.join(dir, f)));
  for (const x of warnings) console.log(`warning  ${x}`);
  if (errors.length) die(...errors.map((e) => `error    ${e}`), `${errors.length} to fix in storyboard.json`);
}

const steps = {
  charts(film) {
    const arc = path.resolve(SKILL, "../arc-diagram");
    if (!fs.existsSync(path.join(arc, "src/cli.ts"))) die(`the arc-diagram skill isn't installed at ${arc}`);
    if (!fs.existsSync(path.join(arc, "node_modules"))) quiet("npm", ["ci", "--no-audit", "--no-fund"], { cwd: arc });
    const theme = film.theme ?? "arc", mode = film.mode ?? "dark", charts = {}, out = path.join(film.dir, "out/charts");
    for (const file of new Set((film.scenes ?? []).map((s) => s.chart).filter(Boolean))) {
      const src = path.resolve(film.dir, file);
      if (!fs.existsSync(src)) continue; // the storyboard check names it
      const name = path.basename(file, ".mmd"), work = path.join(film.w, "charts");
      const draw = (...more) => { const r = spawnSync(process.execPath, ["src/cli.ts", "render", src, "--name", name, "--theme", theme, "--mode", mode, ...more], { cwd: arc, encoding: "utf8", maxBuffer: 1 << 28 }); if (r.status !== 0) die(`${file}: ${(r.stderr.trim() || r.stdout.trim()).split("\n").slice(0, 12).join("\n")}`); return r.stdout; };
      const drawn = JSON.parse(draw("--out-dir", work, "--formats", "svg,parts.json", "--engine", "curated", "--no-legend", "--fonts", "system", "--json"));
      if (drawn.fallbackReason) die(`${file}: a ${drawn.diagramType} can't be filmed as it is: ${drawn.fallbackReason}`);
      charts[file] = readChart(fs.readFileSync(path.join(work, `${name}.svg`), "utf8"), read(path.join(work, `${name}.parts.json`)));
      for (const x of drawn.warnings) console.log(`warning  ${file}: ${x}`);
      draw("--out-dir", out, "--formats", "svg,png,html");
    }
    report(film, charts);
    save(path.join(film.w, "charts.json"), charts);
    fs.cpSync(path.join(arc, "assets/fonts"), path.join(film.w, "fonts"), { recursive: true });
    console.log(`charts   ${Object.keys(charts).length} drawn in out/charts; look at each PNG`);
  },

  voice(film) {
    const text = film.scenes.map((s) => parseSay(s.say).text).join("\n\n"), out = path.join(film.w, "voice.wav"), log = path.join(film.w, "voice.json");
    const take = film.voice.startsWith("file:") ? fs.readFileSync(path.resolve(film.dir, film.voice.slice(5))) : "";
    const key = createHash("sha256").update(film.voice).update(text).update(take).digest("hex");
    if (!(fs.existsSync(log) && fs.existsSync(out) && read(log).key === key)) {
      fs.writeFileSync(path.join(film.w, "narration.txt"), text + "\n");
      record({ voice: film.voice, textFile: path.join(film.w, "narration.txt"), out, dir: film.dir, hf });
      save(log, { key, heard: listen(out, film.w, hf) });
    }
    const script = film.scenes.flatMap((s) => parseSay(s.say).words), { matched, missed } = align(script, read(log).heard);
    console.log(`voice    ${seconds(out).toFixed(1)} s, ${script.length} words, ${(matched * 100).toFixed(0)}% heard back${missed.length ? `; not heard: ${missed.slice(0, 12).join(" ")}` : ""}`);
    if (matched < 0.85) die("the recording doesn't say the script: listen to .work/voice.wav, then respell what it got wrong or change the voice");
  },

  build(film) {
    const charts = read(need(path.join(film.w, "charts.json"), "charts")), { heard } = read(need(path.join(film.w, "voice.json"), "voice"));
    report(film, charts);
    const voiceFile = path.join(film.w, "voice.wav"), { rate, data } = samples(voiceFile), length = data.length / rate;
    const said = film.scenes.map((s) => parseSay(s.say)), { times: all } = align(said.flatMap((s) => s.words), heard);
    let k = 0; const times = said.map((s) => all.slice(k, (k += s.words.length)));
    const cuts = [0, ...times.slice(1).map((t, i) => quietest(data, rate, Math.max(times[i].at(-1).start + 0.1, times[i].at(-1).end - 0.35), t[0].start + 0.35)), length];
    const { plan, total, warnings } = schedule(film.scenes.map((s, i) => {
      const [from, to] = voiced(data, rate, cuts[i], cuts[i + 1]), parts = s.beats ?? s.lines;
      return { id: s.id, chart: s.chart, from, to, marks: parts.map((_, n) => (said[i].marks[n + 1] === undefined ? null : times[i][said[i].marks[n + 1]].start)) };
    }), film.tempo ?? 1);
    for (const x of warnings) console.log(`warning  ${x}`);
    const dir = path.join(film.w, "hf"); fs.rmSync(path.join(dir, "compositions"), { recursive: true, force: true }); fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
    const out = path.join(dir, "assets/mix.wav");
    mix({ voiceFile, plan, total, tempo: film.tempo ?? 1, music: film.music ?? "none", dir: film.dir, workDir: film.w, out });
    hf(["--version"]);
    writeProject({ film, charts, plan, total, times, dir, fonts: path.join(film.w, "fonts"), gsap: path.join(SKILL, "node_modules/gsap/dist/gsap.min.js"), mix: seconds(out) });
    save(path.join(film.w, "plan.json"), { total, scenes: plan.map(({ id, start, dur, beats, pull }) => ({ id, start, dur, beats, pull })) });
    console.log(`build    ${total.toFixed(1)} s: ${plan.map((s) => `${s.id} ${s.start.toFixed(1)}`).join(", ")}`);
  },

  check(film) {
    const dir = path.join(film.w, "hf"), { scenes, total } = read(need(path.join(film.w, "plan.json"), "build"));
    const found = JSON.parse(hf(["check", "--json"], { cwd: dir, verdict: true }));
    save(path.join(film.w, "check.json"), found);
    const errors = Object.values(found).flatMap((v) => v?.findings ?? []).filter((f) => f.severity === "error");
    const at = [0, ...scenes.flatMap((s) => [...s.beats.map((t, i) => s.start + Math.min(t + 0.8, (s.beats[i + 1] ?? Infinity) - 0.35)), ...(s.pull ? [s.start + s.pull + 1.1] : [])]), total - 0.3].map((t) => t.toFixed(2));
    const frames = path.join(film.w, "frames"); fs.rmSync(frames, { recursive: true, force: true });
    hf(["snapshot", "--at", [...new Set(at)].join(","), "--no-end", "--output", frames], { cwd: dir });
    console.log(`check    ${errors.length || "no"} errors; ${at.length} frames, one a beat. Look at ${fs.readdirSync(frames).filter((f) => f.startsWith("contact")).map((f) => `.work/frames/${f}`).join(", ")}`);
    if (errors.length) die(...errors.map((e) => `error    at ${e.time ?? "?"} s, ${e.code} ${e.selector ?? ""}: ${e.message}`));
  },

  render(film) {
    const dir = path.join(film.w, "hf"), out = path.join(film.dir, "out", `${film.name}.mp4`), { total } = read(need(path.join(film.w, "plan.json"), "build"));
    hf(["render", "--output", out, "--quality", "delivery", "--quiet"], { cwd: dir });
    const v = JSON.parse(quiet("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", out])), pic = v.streams.find((s) => s.codec_type === "video"), snd = v.streams.find((s) => s.codec_type === "audio");
    const { matched, missed } = align(film.scenes.flatMap((s) => parseSay(s.say).words), listen(out, film.w, hf)), loud = loudness(out);
    const frames = path.join(film.w, "frames"); fs.mkdirSync(frames, { recursive: true });
    ffmpeg("-i", out, "-vf", `fps=15/${v.format.duration},scale=640:-1,tile=3x5`, "-frames:v", "1", path.join(frames, "film.jpg"));
    const wrong = [[pic?.width === 1920 && pic?.height === 1080, "not 1920x1080"], [snd, "no sound"], [Math.abs(v.format.duration - total) < 0.2, `${v.format.duration} s long, planned ${total}`], [matched >= 0.85, `only ${(matched * 100).toFixed(0)}% of the script can be heard over the mix: ${missed.join(" ")}`], [Math.abs(loud.lufs + 14) < 2, `${loud.lufs} LUFS, not near -14`]].filter(([ok]) => !ok).map(([, why]) => `error    ${why}`);
    console.log(`render   out/${film.name}.mp4: ${Number(v.format.duration).toFixed(1)} s, ${(v.format.size / 1e6).toFixed(1)} MB, ${loud.lufs} LUFS, peak ${loud.peak} dB, ${(matched * 100).toFixed(0)}% of the script heard back. Look at .work/frames/film.jpg`);
    if (wrong.length) die(...wrong);
  },
};

if (args[0] === "on") {
  const [, host, ...rest] = args, dir = path.resolve(rest.pop() ?? "."), todo = rest;
  if (!todo.length || todo.some((s) => !STEPS.includes(s))) die(`usage: film.mjs on <host> <${STEPS.join("|")}>... <film-dir>`);
  need(path.join(dir, ".work/charts.json"), "charts");
  const base = ".cache/arc-diagram-content", there = `${base}/films/${path.basename(dir)}`, run = (cmd, a) => execFileSync(cmd, a, { stdio: "inherit" });
  if (!/^[\w.-]+$/.test(path.basename(dir))) die("the film's folder name has characters a remote shell would read; rename it");
  run("ssh", ["-o", "BatchMode=yes", host, `mkdir -p ${base}/skill ${there}`]);
  run("rsync", ["-a", "--exclude", "node_modules", "--exclude", ".venv", "--exclude", "example", `${SKILL}/`, `${host}:${base}/skill/`]);
  run("rsync", ["-a", "--exclude", ".work/hf", `${dir}/`, `${host}:${there}/`]);
  let failed = false;
  try { run("ssh", ["-o", "BatchMode=yes", "-o", "ServerAliveInterval=30", host, `export PATH=/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH; for s in ${todo.join(" ")}; do node ${base}/skill/scripts/film.mjs $s ${there} || exit 1; done`]); } catch { failed = true; }
  run("rsync", ["-a", "--exclude", ".hyperframes", `${host}:${there}/.work`, `${host}:${there}/out`, `${dir}/`]);
  console.log(`on ${host}  copied back to ${dir}`);
  process.exit(failed ? 1 : 0);
}
const dir = path.resolve(args.at(-1) ?? "."), todo = args.slice(0, -1);
if (!todo.length || todo.some((s) => !steps[s])) die("usage: film.mjs <charts|voice|build|check|render>... <film-dir>", "       film.mjs on <host> <voice|build|check|render>... <film-dir>");
const film = load(dir);
try { for (const s of todo) steps[s](film); } catch (e) { die(`error    ${e.message}`); }
