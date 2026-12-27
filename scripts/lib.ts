/** What the checks here share: how they stop, read files and start other programs. */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Path, Runtime, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";

/** Ends a command with a message for its user (none when empty) and an exit code. */
export class Stop extends Schema.TaggedError<Stop>()("Stop", { message: Schema.String, code: Schema.Int }) {
  override readonly [Runtime.errorExitCode] = this.code;
  override readonly [Runtime.errorReported] = false;
}
export const stop = (message: string, code = 2): Effect.Effect<never, Stop> => Effect.fail(new Stop({ message, code }));

/** Runs a command line. A Stop prints its message, if any, to stderr and sets the exit code. */
export const main = <E>(program: Effect.Effect<void, E, NodeServices.NodeServices>) =>
  program.pipe(
    Effect.tapError((e) => (e instanceof Stop && e.message !== "" ? Console.error(e.message) : Effect.void)),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );

/** The repo these scripts check: the folder above scripts/. */
export const repoRoot = Effect.gen(function* () {
  const path = yield* Path.Path;
  return path.dirname(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))));
});

/** Whether a path exists, as existsSync said it: false for anything that can't be told. */
export const exists = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    return yield* fs.exists(file);
  }).pipe(Effect.orElseSucceed(() => false));

/** A file's text with a leading byte order mark kept, as readFileSync gave it. */
export const readText = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(yield* fs.readFile(file));
});

/** The names of the folders in a folder (links to folders are not folders), sorted. */
export const folders = Effect.fnUntraced(function* (at: string) {
  const fs = yield* FileSystem.FileSystem;
  const entries = yield* fs.readDirectoryEntries(at);
  return entries.filter((e) => e.type === "Directory").map((e) => e.name).sort();
});

/** Runs a program to its end. One that can't start exits 127. */
export const capture = Effect.fnUntraced(
  function* (command: string, args: ReadonlyArray<string>, options: ChildProcess.CommandOptions = {}) {
    const child = yield* ChildProcess.make(command, [...args], { extendEnv: true, stdin: "ignore", ...options });
    const [out, err, code] = yield* Effect.all(
      [Stream.mkString(Stream.decodeText(child.stdout)), Stream.mkString(Stream.decodeText(child.stderr)), child.exitCode],
      { concurrency: 3 },
    );
    return { out, err, code: Number(code) };
  },
  Effect.scoped,
  Effect.catchTag("PlatformError", (e) => Effect.succeed({ out: "", err: e.message, code: 127 })),
);
