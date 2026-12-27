import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Path, Runtime, Schema, Stream } from "effect";
import { CliConfig, CliError, CliOutput } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export interface RunResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number;
}

/** Runs a command and collects its output and exit code. */
export const runCommand = Effect.fn("runCommand")(function* (
  command: string,
  args: ReadonlyArray<string>,
  cwd?: string,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = ChildProcess.make(command, [...args], cwd !== undefined ? { cwd } : {});
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(child);
      const [stdout, stderr, code] = yield* Effect.all(
        [
          Stream.mkString(handle.stdout.pipe(Stream.decodeText())),
          Stream.mkString(handle.stderr.pipe(Stream.decodeText())),
          handle.exitCode,
        ],
        { concurrency: 3 },
      );
      return { stdout, stderr, code: Number(code) } satisfies RunResult;
    }),
  );
});

/** The skill folder this script lives in. */
export const skillDirectory = Effect.gen(function* () {
  const path = yield* Path.Path;
  const script = yield* path.fromFileUrl(new URL(import.meta.url));
  return path.dirname(path.dirname(script));
});

/** Prints a message to stderr and sets the exit code without failing through the CLI. */
export const reportFailure = (message: string, code = 1): Effect.Effect<void> =>
  Effect.gen(function* () {
    yield* Console.error(message);
    yield* markFailed(code);
  });

/** Leaves the process with a non-zero exit code. */
export const markFailed = (code = 1): Effect.Effect<void> =>
  Effect.sync(() => {
    process.exitCode = code;
  });

/** Finds an executable on PATH, or takes CHROME_PATH for the browser. */
export const findBrowser = Effect.fn("findBrowser")(function* () {
  const configured = process.env.CHROME_PATH;
  if (configured !== undefined && configured.length > 0) return configured;
  for (const name of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"]) {
    const res = yield* runCommand("sh", ["-c", `command -v ${name}`]).pipe(Effect.catch(() => Effect.succeed({ stdout: "", stderr: "", code: 1 })));
    const found = res.stdout.trim();
    if (res.code === 0 && found.length > 0) return found;
  }
  return undefined;
});

/** Ends a command with a message for its user (none when empty) and an exit code. */
export class Stop extends Schema.TaggedError<Stop>()("Stop", { message: Schema.String, code: Schema.Int }) {
  override readonly [Runtime.errorExitCode] = this.code;
  override readonly [Runtime.errorReported] = false;
}
export const stop = (message: string, code = 2): Effect.Effect<never, Stop> => Effect.fail(new Stop({ message, code }));

/** The short reason a command line was refused, in the words the scripts have always used. */
const usageMessage = (e: CliError.CliError | undefined): string => {
  if (e === undefined) return "bad usage";
  if (e._tag === "UnrecognizedOption") return `unknown option ${e.option}`;
  const missing = /^Missing value for flag (--[\w-]+)/.exec(e.message);
  return missing ? `${missing[1]} needs a value` : e.message;
};

/**
 * Runs a command line. A Stop prints its message on stderr and sets the exit code. Every command
 * line error ends with `usage(its message)` on stderr and exit code 2, not the page of help.
 * The built-in flags (--help, --version) are off: each script answers its own.
 */
export const main = <E>(program: Effect.Effect<void, E, NodeServices.NodeServices>, usage: (message: string) => string) =>
  program.pipe(
    Effect.catch((e: E | Stop): Effect.Effect<never, E | Stop> =>
      CliError.isCliError(e) && e._tag === "ShowHelp"
        ? stop(usage(usageMessage(e.errors[0])))
        : Effect.fail(e),
    ),
    Effect.tapError((e) => (e instanceof Stop && e.message !== "" ? Console.error(e.message) : Effect.void)),
    Effect.provide(CliConfig.layer({ builtIns: [] })),
    Effect.provide(CliOutput.layerPresenter({ present: (event) => (event._tag === "InvalidInvocation" ? Effect.void : CliOutput.defaultPresenter.present(event)) })),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );

/** A file's text as it is, a leading byte order mark included, so a page can be written back unchanged. */
export const readText = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(yield* fs.readFile(file));
});

/** The system's name for why a read or write failed, such as ENOENT. */
export const failureCode = (e: { readonly reason: { readonly cause?: unknown } }): string =>
  String((e.reason.cause as { readonly code?: unknown } | undefined)?.code);

/**
 * The help a script prints for --help: the `//` lines at the left margin of its own source, after
 * the first line, as they are. The capture scripts keep their help in their header comment.
 */
export const headerHelp = Effect.fnUntraced(function* (moduleUrl: string) {
  const path = yield* Path.Path;
  const source = yield* readText(yield* path.fromFileUrl(new URL(moduleUrl)));
  return source.split("\n").slice(1).filter((l) => l.startsWith("//")).map((l) => l.replace(/^\/\/ ?/, "")).join("\n");
});
