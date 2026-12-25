// The narrator, the words as heard, and the finished mix. Free, local voices only.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

/** `verdict`: the command exits 1 to say no, with its report on stdout. */
const quiet = (cmd, args, { verdict, ...opts } = {}) => { try { return execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"], ...opts }); }
  catch (e) { if (verdict && e.stdout) return e.stdout; throw new Error(e.code === "ENOENT" ? `${cmd} isn't installed, or isn't on PATH` : `${cmd} failed: ${(e.stderr || e.stdout || e.message).toString().trim().split("\n").slice(-6).join("\n")}`); } };
export const ffmpeg = (...args) => quiet("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args]);
export const seconds = (file) => Number(quiet("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]));
export { quiet };

export const studioDir = () => { const dir = process.env.CONTENT_STUDIO ?? path.join(process.env.HOME, "content-studio"); return fs.existsSync(path.join(dir, "studio/tools/voice.py")) ? path.join(dir, "studio") : null; };
const needStudio = (what) => studioDir() ?? (() => { throw new Error(`${what} needs the content-studio repo at ~/content-studio (or set CONTENT_STUDIO)`); })();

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
export function record({ voice, textFile, out, dir, hf }) {
  const [kind, name] = [voice.slice(0, voice.indexOf(":")), voice.slice(voice.indexOf(":") + 1)];
  if (kind === "file") ffmpeg("-i", path.resolve(dir, name), "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", out);
  else if (kind === "studio") quiet("python3", ["-c", SPEAK, needStudio(`voice ${voice}`), name, textFile, out]);
  else { hf(["tts", "--text-file", textFile, "--voice", name, "--output", `${out}.raw.wav`]); ffmpeg("-i", `${out}.raw.wav`, "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", out); fs.rmSync(`${out}.raw.wav`); }
}

/** The words the recogniser hears in an audio or video file. */
export function listen(file, workDir, hf) {
  const dir = fs.mkdtempSync(path.join(workDir, "listen-"));
  try { hf(["transcribe", file, "--dir", dir, "--engine", "whisper", "--model", "base.en", "--json"]); return JSON.parse(fs.readFileSync(path.join(dir, "transcript.json"), "utf8")); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** 16-bit mono samples of a WAV this skill wrote. */
export function samples(file) {
  const b = fs.readFileSync(file); let at = 12;
  while (b.toString("latin1", at, at + 4) !== "data") at += 8 + b.readUInt32LE(at + 4) + (b.readUInt32LE(at + 4) & 1);
  const n = Math.min(b.readUInt32LE(at + 4), b.length - at - 8) >> 1;
  return { rate: b.readUInt32LE(24), data: Int16Array.from({ length: n }, (_, i) => b.readInt16LE(at + 8 + i * 2)) };
}

const BED = `
import sys, numpy as np, soundfile as sf
sys.path.insert(0, sys.argv[1] + "/render-short"); import audio2
total = float(sys.argv[2])
bed = audio2.music_v2(total, bpm=92, outro_from=total - 4.0, prog="warm", drums=False, arp="saw", arpGain=0.55, padGain=1.0)
sf.write(sys.argv[3], bed[: int(total * audio2.SR)].astype(np.float32), audio2.SR)
`;
/** Each scene's cut of the voice at its place, the music under it, all brought to -14 LUFS. */
export function mix({ voiceFile, plan, total, tempo, music, dir, workDir, out }) {
  let bed = null;
  if (music === "studio") { bed = path.join(workDir, "bed.wav"); quiet("uv", ["run", "-q", "--with", "numpy", "--with", "scipy", "--with", "soundfile", "python", "-c", BED, needStudio("music: studio"), String(total), bed]); }
  else if (music?.startsWith("file:")) bed = path.resolve(dir, music.slice(5));
  const inputs = plan.flatMap((s) => ["-ss", String(s.from), "-to", String(s.to), "-i", voiceFile]);
  const parts = plan.map((s, i) => `[${i}:a]atempo=${tempo},afade=t=in:d=0.02,areverse,afade=t=in:d=0.04,areverse,adelay=${Math.round((s.start + s.lead) * 1000)}:all=1[v${i}]`);
  const voice = `${plan.map((_, i) => `[v${i}]`).join("")}amix=inputs=${plan.length}:normalize=0,apad=whole_dur=${total},aresample=48000`;
  const finish = `loudnorm=I=-14:TP=-1.5:LRA=11,apad=pad_dur=1,atrim=0:${total},afade=t=out:st=${total - 1.2}:d=1.2[out]`;
  const graph = bed
    ? `${voice},asplit=2[vo][key];[${plan.length}:a]aresample=48000,volume=-15dB[bed];[bed][key]sidechaincompress=threshold=0.02:ratio=6:attack=15:release=380[duck];[vo][duck]amix=inputs=2:normalize=0:duration=first,${finish}`
    : `${voice},${finish}`;
  ffmpeg(...inputs, ...(bed ? ["-stream_loop", music === "studio" ? "0" : "-1", "-i", bed] : []), "-filter_complex", `${parts.join(";")};${graph}`, "-map", "[out]", "-ar", "48000", "-ac", "2", out);
  if (music === "studio") fs.rmSync(bed);
}
export function loudness(file) {
  const log = quiet("sh", ["-c", 'ffmpeg -hide_banner -nostats -i "$0" -af ebur128=peak=true -f null - 2>&1', file]);
  return { lufs: Number(log.match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1).match(/-?[\d.]+/)[0]), peak: Number(log.match(/Peak:\s+(-?[\d.]+)/)?.[1]) };
}
