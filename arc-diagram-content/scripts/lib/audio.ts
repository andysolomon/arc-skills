// The narrator, the words as heard, and the finished mix. Free, local voices only.
import type { NodeServices } from "@effect/platform-node";
import { Config, Effect, FileSystem, Option, Path, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { fail, Failure, missing, parseJson, why } from "./run.ts";
import type { Heard } from "./timing.ts";

export interface Run {
  /** The command exits 1 to say no, with its report on stdout. */
  readonly verdict?: boolean;
  readonly cwd?: string;
  /** Added to the environment this program has. */
  readonly env?: Readonly<Record<string, string>>;
}
type Services = NodeServices.NodeServices;
/** Runs the renderer's command line (installing it first when it isn't there). */
export type Hf = (argv: ReadonlyArray<string>, opts?: Run) => Effect.Effect<string, unknown, Services>;

/** Runs a program to its end, and says what it printed and how it ended. One that can't start is a PlatformError. */
export const exec = (cmd: string, args: ReadonlyArray<string>, { cwd, env }: Run = {}) =>
  Effect.scoped(Effect.gen(function* () {
    const child = yield* ChildProcess.make(cmd, [...args], { cwd, env: { ...env }, extendEnv: true, stdin: "ignore" });
    const [out, err, code] = yield* Effect.all(
      [Stream.mkString(Stream.decodeText(child.stdout)), Stream.mkString(Stream.decodeText(child.stderr)), child.exitCode],
      { concurrency: 3 },
    );
    return { out, err, code: Number(code) };
  }));

export const quiet = (cmd: string, args: ReadonlyArray<string>, { verdict = false, ...run }: Run = {}): Effect.Effect<string, Failure, Services> =>
  exec(cmd, args, run).pipe(
    Effect.flatMap(({ out, err, code }) =>
      code === 0 || (verdict && out) ? Effect.succeed(out) : fail(`${cmd} failed: ${(err || out || `Command failed: ${cmd} ${args.join(" ")}`).trim().split("\n").slice(-6).join("\n")}`)),
    Effect.catchTag("PlatformError", (e) => fail(missing(e) ? `${cmd} isn't installed, or isn't on PATH` : `${cmd} failed: ${why(e)}`)),
  );

export const ffmpeg = (...args: ReadonlyArray<string>) => quiet("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args]);
export const seconds = (file: string) => Effect.map(quiet("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]), Number);

/** The folder of content-studio's tools, or null when there is none. */
export const studioDir = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = Option.getOrElse(yield* Config.option(Config.String("CONTENT_STUDIO")), () => "");
  const root = dir !== "" ? dir : path.join(yield* Config.String("HOME"), "content-studio");
  return (yield* fs.exists(path.join(root, "studio/tools/voice.py"))) ? path.join(root, "studio") : null;
});
const needStudio = Effect.fnUntraced(function* (what: string) {
  return (yield* studioDir) ?? (yield* fail(`${what} needs the content-studio repo at ~/content-studio (or set CONTENT_STUDIO)`));
});

// content-studio falls back to another voice without a word when its server is out of reach.
// Here that is an error: a film must not change narrator by accident.
const SPEAK = `
import json, os, sys, types, urllib.request
root, channel, text, out = sys.argv[1:5]
os.environ.setdefault("STUDIO_ROOT", root); sys.path.insert(0, root + "/tools")
if not os.environ.get("VOICESTUDIO_URL"):
    try: urllib.request.urlopen("http://127.0.0.1:3900/health", timeout=3); os.environ["VOICESTUDIO_URL"] = "http://127.0.0.1:3900"
    except Exception: pass
import voice
if channel not in voice.load_cfg()["channels"]: sys.exit("content-studio has no channel " + channel + "; it has " + ", ".join(voice.load_cfg()["channels"]))
tts = types.ModuleType("tts")
def synth(*a, **k): raise SystemExit("VoiceStudio did not answer: " + str(sys._getframe(1).f_locals["info"].get("error")))
tts.synth = synth; sys.modules["tts"] = tts
print(json.dumps(voice.synth_clip(open(text).read(), out, voice.resolve(channel=channel))))
`;
export const record = Effect.fnUntraced(function* ({ voice, textFile, out, dir, hf }: { voice: string; textFile: string; out: string; dir: string; hf: Hf }) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const kind = voice.slice(0, voice.indexOf(":")), name = voice.slice(voice.indexOf(":") + 1);
  if (kind === "file") yield* ffmpeg("-i", path.resolve(dir, name), "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", out);
  else if (kind === "studio") yield* quiet("python3", ["-c", SPEAK, yield* needStudio(`voice ${voice}`), name, textFile, out]);
  else {
    yield* hf(["tts", "--text-file", textFile, "--voice", name, "--output", `${out}.raw.wav`]);
    yield* ffmpeg("-i", `${out}.raw.wav`, "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", out);
    yield* fs.remove(`${out}.raw.wav`);
  }
});

// What the recogniser says about a word beyond these three is kept, because the log holds it as it came.
export const Words = Schema.Array(Schema.StructWithRest(Schema.Struct({ text: Schema.String, start: Schema.Number, end: Schema.Number }), [Schema.Record(Schema.String, Schema.Unknown)]));
/** The words the recogniser hears in an audio or video file. */
export const listen = Effect.fnUntraced(function* (file: string, workDir: string, hf: Hf) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = yield* fs.makeTempDirectory({ directory: workDir, prefix: "listen-" });
  return yield* Effect.gen(function* () {
    yield* hf(["transcribe", file, "--dir", dir, "--engine", "whisper", "--model", "base.en", "--json"]);
    return (yield* parseJson(Words)(yield* fs.readFileString(path.join(dir, "transcript.json")))) as ReadonlyArray<Heard>;
  }).pipe(Effect.ensuring(Effect.ignore(fs.remove(dir, { recursive: true, force: true }))));
});

/** 16-bit mono samples of a WAV this skill wrote. */
export function parseWav(b: Buffer): { rate: number; data: Int16Array } {
  let at = 12;
  while (b.toString("latin1", at, at + 4) !== "data") at += 8 + b.readUInt32LE(at + 4) + (b.readUInt32LE(at + 4) & 1);
  const n = Math.min(b.readUInt32LE(at + 4), b.length - at - 8) >> 1;
  return { rate: b.readUInt32LE(24), data: Int16Array.from({ length: n }, (_, i) => b.readInt16LE(at + 8 + i * 2)) };
}
export const samples = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const bytes = yield* fs.readFile(file);
  return yield* Effect.try({ try: () => parseWav(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)), catch: (e) => new Failure({ message: why(e) }) });
});

const BED = `
import sys, numpy as np, soundfile as sf
sys.path.insert(0, sys.argv[1] + "/render-short"); import audio2
total = float(sys.argv[2])
bed = audio2.music_v2(total, bpm=92, outro_from=total - 4.0, prog="warm", drums=False, arp="saw", arpGain=0.55, padGain=1.0)
sf.write(sys.argv[3], bed[: int(total * audio2.SR)].astype(np.float32), audio2.SR)
`;
/** What the mix needs of each scene. */
export interface Cut { readonly start: number; readonly lead: number; readonly from: number; readonly to: number }
/** Each scene's cut of the voice at its place, the music under it, all brought to -14 LUFS. */
export const mix = Effect.fnUntraced(function* ({ voiceFile, plan, total, tempo, music, dir, workDir, out }: {
  voiceFile: string; plan: ReadonlyArray<Cut>; total: number; tempo: number; music: string; dir: string; workDir: string; out: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  let bed: string | null = null;
  if (music === "studio") {
    bed = path.join(workDir, "bed.wav");
    yield* quiet("uv", ["run", "-q", "--with", "numpy", "--with", "scipy", "--with", "soundfile", "python", "-c", BED, yield* needStudio("music: studio"), String(total), bed]);
  } else if (music.startsWith("file:")) bed = path.resolve(dir, music.slice(5));
  const inputs = plan.flatMap((s) => ["-ss", String(s.from), "-to", String(s.to), "-i", voiceFile]);
  const parts = plan.map((s, i) => `[${i}:a]atempo=${tempo},afade=t=in:d=0.02,areverse,afade=t=in:d=0.04,areverse,adelay=${Math.round((s.start + s.lead) * 1000)}:all=1[v${i}]`);
  const voice = `${plan.map((_, i) => `[v${i}]`).join("")}amix=inputs=${plan.length}:normalize=0,apad=whole_dur=${total},aresample=48000`;
  const finish = `loudnorm=I=-14:TP=-1.5:LRA=11,apad=pad_dur=1,atrim=0:${total},afade=t=out:st=${total - 1.2}:d=1.2[out]`;
  const graph = bed
    ? `${voice},asplit=2[vo][key];[${plan.length}:a]aresample=48000,volume=-15dB[bed];[bed][key]sidechaincompress=threshold=0.02:ratio=6:attack=15:release=380[duck];[vo][duck]amix=inputs=2:normalize=0:duration=first,${finish}`
    : `${voice},${finish}`;
  yield* ffmpeg(...inputs, ...(bed ? ["-stream_loop", music === "studio" ? "0" : "-1", "-i", bed] : []), "-filter_complex", `${parts.join(";")};${graph}`, "-map", "[out]", "-ar", "48000", "-ac", "2", out);
  if (music === "studio") yield* fs.remove(bed!);
});

export const loudness = Effect.fnUntraced(function* (file: string) {
  const log = yield* quiet("sh", ["-c", 'ffmpeg -hide_banner -nostats -i "$0" -af ebur128=peak=true -f null - 2>&1', file]);
  return { lufs: Number(log.match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0]), peak: Number(log.match(/Peak:\s+(-?[\d.]+)/)?.[1]) };
});
