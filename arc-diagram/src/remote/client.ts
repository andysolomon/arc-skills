/** Talks to arc-diagram-web, and remembers on this machine which links and reviews are ours. */
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { Data, Effect, FileSystem, Path, Schema } from "effect";

export const DEFAULT_SERVER = "https://arc-diagram-web.andrewsolomon-edu.workers.dev";

/** `status` is 0 when no answer came, or one that isn't from arc-diagram-web. */
export class RemoteError extends Data.TaggedError("RemoteError")<{ readonly status: number; readonly message: string }> {}

/** The address of a server without a path. A token is sent to it, so it has to be HTTPS or this machine. */
export const serverOrigin = (raw: string): Effect.Effect<string, RemoteError> => {
  const url = URL.parse(raw);
  const local = url !== null && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return url !== null && (url.protocol === "https:" || (url.protocol === "http:" && local))
    ? Effect.succeed(url.origin)
    : Effect.fail(new RemoteError({ status: 0, message: `The server has to be an https address: ${raw}` }));
};

export const request = <A>(
  url: string,
  answer: Schema.Codec<A, unknown>,
  options: { readonly method?: string; readonly body?: unknown; readonly token?: string } = {},
): Effect.Effect<A, RemoteError> =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, {
        method: options.method ?? "GET",
        // A redirect would pass the token on
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
        headers: {
          ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
          ...(options.token !== undefined ? { authorization: `Bearer ${options.token}` } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
      const json = (await response.json().catch(() => undefined)) as { readonly error?: unknown } | undefined;
      if (typeof json?.error === "string") throw new RemoteError({ status: response.status, message: json.error });
      if (response.status >= 500) throw new RemoteError({ status: response.status, message: `${new URL(url).origin} has a problem (${response.status}).` });
      if (!response.ok || json === undefined) {
        throw new RemoteError({ status: 0, message: `${new URL(url).origin} doesn't take links and reviews.` });
      }
      return Schema.decodeUnknownSync(answer)(json);
    },
    catch: (cause) =>
      cause instanceof RemoteError
        ? cause
        : new RemoteError({ status: cause instanceof TypeError || cause instanceof DOMException ? 503 : 0, message: `${new URL(url).origin} can't be reached, or didn't answer as expected.` }),
  });

/** Whether trying again later may work: no connection, too many requests, or a server that is down. */
export const mayPass = (e: RemoteError): boolean => e.status === 429 || e.status >= 500;

export const CreatedSchema = Schema.Struct({ id: Schema.String, token: Schema.String });
export type Created = typeof CreatedSchema.Type;

/**
 * One file for each link or review, named after what it is for. Running a command again finds the
 * one made before, and commands that run side by side never write to the same file.
 */
export const remembered = (...what: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const state = process.env["XDG_STATE_HOME"] ?? "";
    const dir = path.join(path.isAbsolute(state) ? state : path.join(homedir(), ".local", "state"), "arc-diagram");
    const file = path.join(dir, `${createHash("sha256").update(JSON.stringify(what)).digest("hex").slice(0, 32)}.json`);
    return {
      get: fs.readFileString(file).pipe(
        Effect.flatMap((text) => Effect.try({ try: () => Schema.decodeUnknownSync(CreatedSchema)(JSON.parse(text)), catch: () => undefined })),
        Effect.catchCause(() => Effect.succeed(undefined)),
      ),
      // The token lets its holder change the link, so only this user can read it
      set: ({ id, token }: Created) =>
        fs
          .makeDirectory(dir, { recursive: true, mode: 0o700 })
          .pipe(Effect.andThen(fs.writeFileString(file, JSON.stringify({ id, token }), { mode: 0o600 }))),
      forget: fs.remove(file, { force: true }),
    };
  });
