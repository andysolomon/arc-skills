import { Console, Effect, Path, Stream } from "effect";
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
    const res = yield* runCommand("sh", ["-c", `command -v ${name}`]);
    const found = res.stdout.trim();
    if (res.code === 0 && found.length > 0) return found;
  }
  return undefined;
});
