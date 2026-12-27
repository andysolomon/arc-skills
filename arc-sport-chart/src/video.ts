/** A tracks chart as an MP4: one picture for each frame, joined by ffmpeg. */
import { Effect, FileSystem, Path, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { Look } from "./css.ts";
import { HOLD } from "./ground.ts";
import { fontsBeside, pngOf } from "./png.ts";
import { svgOf } from "./render.ts";
import { ChartSourceError, parseChart } from "./spec.ts";

export class VideoError extends Schema.TaggedError<VideoError>()("VideoError", { message: Schema.String }) {}

export const FPS = 30;
/** The seconds each frame shows: the run from 0 to its end, and then its end held. */
export const frameTimes = (duration: number, fps = FPS): ReadonlyArray<number> => Array.from({ length: Math.ceil((duration + HOLD) * fps) + 1 }, (_, i) => Math.min(duration, i / fps));

export const renderMp4 = Effect.fn("renderMp4")(function* (source: string, look: Look & { readonly mode: "light" | "dark"; readonly width?: number }, file: string) {
  const spec = yield* parseChart(source);
  if (spec.kind !== "tracks") return yield* new ChartSourceError({ message: `only a tracks chart moves, so only it makes an mp4; this is a ${spec.kind} chart` });
  const [fs, path, spawner, fonts] = [yield* FileSystem.FileSystem, yield* Path.Path, yield* ChildProcessSpawner.ChildProcessSpawner, yield* fontsBeside()];
  const folder = yield* fs.makeTempDirectoryScoped({ prefix: "arc-sport-chart-" });
  for (const [i, at] of frameTimes(spec.duration).entries()) {
    yield* fs.writeFile(path.join(folder, `frame-${String(i).padStart(5, "0")}.png`), yield* pngOf(yield* svgOf(spec, { ...look, at }), fonts));
  }
  // H.264 wants even sides, and yuv420p plays everywhere.
  const args = ["-y", "-loglevel", "error", "-framerate", `${FPS}`, "-i", path.join(folder, "frame-%05d.png"), "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file];
  const code = yield* spawner.exitCode(ChildProcess.make("ffmpeg", args)).pipe(Effect.mapError(() => new VideoError({ message: "an mp4 needs ffmpeg on the PATH, and it could not be started" })));
  if (code !== 0) return yield* new VideoError({ message: `ffmpeg stopped with code ${code}` });
}, Effect.scoped);
