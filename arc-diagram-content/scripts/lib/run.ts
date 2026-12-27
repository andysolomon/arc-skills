/** What every step shares: how a command ends, and how a program's error reads as text. */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Runtime, Schema } from "effect";

/** Ends a command with a message for its user and an exit code. */
export class Stop extends Schema.TaggedError<Stop>()("Stop", { message: Schema.String, code: Schema.Int }) {
  override readonly [Runtime.errorExitCode] = this.code;
  override readonly [Runtime.errorReported] = false;
}
/** What went wrong while a step ran: a step prints it as `error    <message>`. */
export class Failure extends Schema.TaggedError<Failure>()("Failure", { message: Schema.String }) {}

export const stop = (message: string, code = 1): Effect.Effect<never, Stop> => Effect.fail(new Stop({ message, code }));
export const die = (...lines: ReadonlyArray<string>): Effect.Effect<never, Stop> => stop(lines.join("\n"));
export const fail = (message: string): Effect.Effect<never, Failure> => Effect.fail(new Failure({ message }));

/** The text of an error as Node words it: a platform error says what Node said. */
export const why = (e: unknown): string => {
  const reason = (e as { reason?: { cause?: unknown } } | null)?.reason;
  const cause = reason?.cause;
  if (cause instanceof Error) return cause.message;
  return e instanceof Error ? e.message : String(e);
};

/** Runs a command line. A Stop prints its message and sets the exit code. */
export const main = <E>(program: Effect.Effect<void, E, NodeServices.NodeServices>) =>
  program.pipe(
    Effect.tapError((e) => (e instanceof Stop && e.message !== "" ? Console.error(e.message) : Effect.void)),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );

/** Decodes the text of a JSON file. A schema that is to be saved again as it was read names the fields it doesn't know with `Schema.StructWithRest`. */
export const parseJson = <A, I>(schema: Schema.Codec<A, I>) => (text: string) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text);
/** The same for a file whose shape someone else's check has to say. */
export const parseAny = parseJson(Schema.Unknown);

/** True when a program couldn't be started because there is none of that name. */
export const missing = (e: unknown): boolean => (e as { reason?: { cause?: { code?: unknown } } } | null)?.reason?.cause?.code === "ENOENT";
