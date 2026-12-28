/** A chart that runs as an MP4: one picture for each frame, joined by ffmpeg. */
import { Effect, FileSystem, Path, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { Look } from "./css.ts";
import { HOLD } from "./ground.ts";
import { REST } from "./surface.ts";
import { runOf } from "./view.ts";
import { fontsBeside, pngOf } from "./png.ts";
import { storySvgOf, svgOf } from "./render.ts";
import { parseStory } from "./story.ts";
import { article, ChartSourceError, parseChart } from "./spec.ts";

export class VideoError extends Schema.TaggedError<VideoError>()("VideoError", { message: Schema.String }) {}

export const FPS = 30;
/** The seconds each frame shows: the run from 0 to its end, and then its end held. */
export const frameTimes = (duration: number, fps = FPS, hold = HOLD): ReadonlyArray<number> => Array.from({ length: Math.ceil((duration + hold) * fps) + 1 }, (_, i) => Math.min(duration, i / fps));

/** The seconds each frame of a story's film shows, from its start to its end. */
export const storyTimes = (total: number, fps = FPS): ReadonlyArray<number> => Array.from({ length: Math.round(total * fps) + 1 }, (_, i) => Math.min(total, i / fps));
/** A story's frame is 1280 by 720, and its film and its png are this many times that: 1920 by 1080. */
export const STORY_SCALE = 1.5;

/** Films pictures into `file`: `picture` draws the frame for a second, as svg, and `scale` is how many pixels each of its units takes. */
const film = Effect.fnUntraced(function* (times: ReadonlyArray<number>, picture: (at: number) => Effect.Effect<string>, scale: number, file: string) {
  const [fs, path, spawner, fonts] = [yield* FileSystem.FileSystem, yield* Path.Path, yield* ChildProcessSpawner.ChildProcessSpawner, yield* fontsBeside()];
  const folder = yield* fs.makeTempDirectoryScoped({ prefix: "arc-sport-chart-" });
  // A picture that holds still is the same from frame to frame, and is drawn once.
  let last: { readonly svg: string; readonly png: Uint8Array } | undefined;
  for (const [i, at] of times.entries()) {
    const svg = yield* picture(at);
    if (last?.svg !== svg) last = { svg, png: yield* pngOf(svg, fonts, scale) };
    yield* fs.writeFile(path.join(folder, `frame-${String(i).padStart(5, "0")}.png`), last.png);
  }
  // H.264 wants even sides, and yuv420p plays everywhere.
  const args = ["-y", "-loglevel", "error", "-framerate", `${FPS}`, "-i", path.join(folder, "frame-%05d.png"), "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file];
  const code = yield* spawner.exitCode(ChildProcess.make("ffmpeg", args)).pipe(Effect.mapError(() => new VideoError({ message: "an mp4 needs ffmpeg on the PATH, and it could not be started" })));
  if (code !== 0) return yield* new VideoError({ message: `ffmpeg stopped with code ${code}` });
}, Effect.scoped);

export const renderMp4 = Effect.fn("renderMp4")(function* (source: string, look: Look & { readonly mode: "light" | "dark"; readonly width?: number }, file: string) {
  const spec = yield* parseChart(source);
  const run = runOf(spec);
  if (run === undefined) return yield* new ChartSourceError({ message: `an mp4 films tracks as they run or a surface as it turns; ${article(spec.kind)} chart holds still` });
  yield* film(frameTimes(run, FPS, spec.kind === "surface" ? REST : HOLD), (at) => svgOf(spec, { ...look, at }), 2, file);
});

/** A story as a 1920 by 1080 film: every scene for its seconds, with a wipe at each cut. */
export const renderStoryMp4 = Effect.fn("renderStoryMp4")(function* (source: string, look: Look & { readonly mode: "light" | "dark" }, file: string) {
  const story = yield* parseStory(source);
  yield* film(storyTimes(story.total), (at) => storySvgOf(story, { ...look, at }), STORY_SCALE, file);
});
