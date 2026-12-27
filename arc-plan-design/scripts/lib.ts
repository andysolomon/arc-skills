/** What the commands here share: how they stop and where the skill lives. */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Path, Runtime, Schema } from "effect";

/** Ends a command with a message for its user (none when empty) and an exit code. */
export class Stop extends Schema.TaggedError<Stop>()("Stop", { message: Schema.String, code: Schema.Int }) {
  override readonly [Runtime.errorExitCode] = this.code;
  override readonly [Runtime.errorReported] = false;
}
export const stop = (message: string, code = 2): Effect.Effect<never, Stop> => Effect.fail(new Stop({ message, code }));

/** Runs a command line. A Stop prints its message on stderr and sets the exit code. */
export const main = <E>(program: Effect.Effect<void, E, NodeServices.NodeServices>) =>
  program.pipe(
    Effect.tapError((e) => (e instanceof Stop && e.message !== "" ? Console.error(e.message) : Effect.void)),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );

/** The skill folder these scripts live in. */
export const skillFolder = Effect.gen(function* () {
  const path = yield* Path.Path;
  return path.dirname(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))));
});

/** A file's text as it is, a leading byte order mark included, so a page can be written back unchanged. */
export const readText = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(yield* fs.readFile(file));
});

/** The system's name for why a read or write failed, such as ENOENT. */
export const failureCode = (e: { readonly reason: { readonly cause?: unknown } }): string =>
  String((e.reason.cause as { readonly code?: unknown } | undefined)?.code);
