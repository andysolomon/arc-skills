import { Console, Duration, Effect, FileSystem, Option, Path, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { renderSvgToPng } from "../export/png.ts";
import { extractArcAnnotations } from "../parser/annotations.ts";
import { renderDiagram } from "../pipeline.ts";
import { THEME_NAMES } from "../themes.ts";
import { CreatedSchema, DEFAULT_SERVER, mayPass, remembered, RemoteError, request, serverOrigin, type Created } from "./client.ts";

/** What arc-diagram-web takes. See `src/server/contract.ts` there. */
const MAX_PICTURE = 700_000;
const MAX_TEXT = 200_000;
const POLL = Duration.seconds(2);

const server = Flag.String("server").pipe(
  Flag.withDefault(process.env["ARC_DIAGRAM_SERVER"] ?? DEFAULT_SERVER),
  Flag.withDescription("Address of arc-diagram-web (default: $ARC_DIAGRAM_SERVER, or the public one)"),
);
const theme = Flag.Literals("theme", THEME_NAMES).pipe(Flag.withAlias("t"), Flag.optional, Flag.withDescription("Built-in arc-diagram theme"));

/** What the drawing says it shows, as the web app says it in a link preview. */
const describe = (svg: string): string =>
  (/<desc id="arc-diagram-desc">([^<]*)<\/desc>/.exec(svg)?.[1] ?? "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** These failures are for the agent to act on, so it gets the reason without a stack trace. */
const explained = <R>(run: Effect.Effect<void, { readonly message: string }, R>): Effect.Effect<void, never, R> =>
  run.pipe(
    Effect.catch((e) =>
      Console.error(e.message).pipe(
        Effect.andThen(
          Effect.sync(() => {
            process.exitCode = 1;
          }),
        ),
      ),
    ),
  );

const DecisionSchema = Schema.Struct({
  decision: Schema.NullOr(Schema.Struct({ source: Schema.String, message: Schema.String, kept: Schema.Number, dropped: Schema.Number })),
});

export const reviewCmd = Command.make(
  "review",
  {
    file: Argument.String("file").pipe(Argument.withDescription("The Mermaid file the changes are for. It doesn't have to exist yet")),
    proposed: Flag.String("proposed").pipe(Flag.withAlias("p"), Flag.withDescription("A file with the diagram as you suggest it")),
    from: Flag.String("from").pipe(Flag.withDefault("Your agent"), Flag.withDescription("Who suggests it, as the page says it")),
    wait: Flag.Finite("wait").pipe(Flag.withDefault(30), Flag.withDescription("Minutes to wait for the answer. 0 only prints the address")),
    theme,
    server,
  },
  (args) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const origin = yield* serverOrigin(args.server);
      const current = Effect.gen(function* () {
        return (yield* fs.exists(args.file)) ? yield* fs.readFileString(args.file) : "";
      });
      const before = yield* current;
      const after = yield* fs.readFileString(args.proposed);
      if (before === after) return yield* Console.log(`${args.proposed} is the same as ${args.file}, so there is nothing to review.`);
      // A diagram that doesn't draw is for the agent to fix, not for the reviewer to find
      const drawn = yield* renderDiagram(after, { theme: Option.getOrUndefined(args.theme), formats: ["svg"] });

      const memory = yield* remembered("review", origin, path.resolve(args.file), before, after);
      const ask = request(`${origin}/api/reviews`, CreatedSchema, {
        method: "POST",
        body: { file: path.basename(args.file).slice(0, 300), from: args.from.slice(0, 300), before, after, theme: drawn.theme.name },
      }).pipe(Effect.tap(memory.set));
      const answerTo = (review: Created) => request(`${origin}/api/reviews/${review.id}/decision`, DecisionSchema, { token: review.token });

      const known = yield* memory.get;
      const review =
        known === undefined
          ? yield* ask
          : // Reviews are kept for a week, and then this asks again
            yield* answerTo(known).pipe(
              Effect.as(known),
              Effect.catchIf((e) => e.status === 404 || e.status === 403, () => ask),
            );
      yield* Console.log(`Review: ${origin}/r/${review.id}`);
      if (args.wait <= 0) return yield* Console.log("Run the same command without --wait 0 to get the answer.");

      const until = Date.now() + args.wait * 60_000;
      const waitForAnswer = Effect.gen(function* () {
        while (true) {
          const { decision } = yield* answerTo(review).pipe(Effect.catchIf(mayPass, () => Effect.succeed({ decision: null })));
          if (decision !== null || Date.now() >= until) return decision;
          yield* Effect.sleep(POLL);
        }
      });
      const decision = yield* waitForAnswer;
      if (decision === null) {
        return yield* Effect.fail(new RemoteError({ status: 0, message: "No answer yet. Run the same command again to keep waiting." }));
      }

      if (decision.source.trim() === "") {
        yield* Console.log(`Nothing was kept, so ${args.file} was not written.`);
      } else if ((yield* current) !== before) {
        const { dir, name, ext } = path.parse(args.file);
        const beside = path.join(dir, `${name}.reviewed${ext}`);
        yield* fs.writeFileString(beside, decision.source);
        yield* Console.log(`${args.file} changed during the review, so it was left alone. The reviewed diagram is in ${beside}.`);
      } else if (decision.source === before) {
        yield* Console.log(`${args.file} stays as it was.`);
      } else {
        yield* fs.writeFileString(args.file, decision.source);
        yield* Console.log(`Saved ${args.file}: ${decision.kept} kept, ${decision.dropped} dropped.`);
      }
      if (decision.message.trim() !== "") yield* Console.log(`\n${decision.message}`);
      yield* memory.forget;
    }).pipe(explained),
).pipe(Command.withDescription("Ask someone to keep or drop each change to a diagram on arc-diagram-web, then save what they kept"));

export const linkCmd = Command.make(
  "link",
  {
    file: Argument.String("file").pipe(Argument.withDescription("The Mermaid file to share")),
    theme,
    mode: Flag.Literals("mode", ["light", "dark", "auto"] as const).pipe(
      Flag.withAlias("m"),
      Flag.optional,
      Flag.withDescription("Color mode of the picture: light, dark, or auto (follows the reader)"),
    ),
    remove: Flag.Boolean("delete").pipe(Flag.withDefault(false), Flag.withDescription("Delete the link made from this file")),
    server,
  },
  (args) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const origin = yield* serverOrigin(args.server);
      const memory = yield* remembered("link", origin, path.resolve(args.file));
      const known = yield* memory.get;

      if (args.remove) {
        if (known === undefined) return yield* Console.log(`No link was made from ${args.file} on this machine.`);
        yield* request(`${origin}/api/links/${known.id}`, Schema.Unknown, { method: "DELETE", token: known.token }).pipe(
          Effect.catchIf((e) => e.status === 404, () => Effect.void),
        );
        yield* memory.forget;
        return yield* Console.log(`Deleted ${origin}/d/${known.id}`);
      }

      const source = yield* fs.readFileString(args.file);
      const notes = extractArcAnnotations(source);
      const drawn = yield* renderDiagram(source, {
        theme: Option.getOrUndefined(args.theme),
        mode: Option.getOrUndefined(args.mode) ?? (notes.mode === "both" ? "auto" : notes.mode),
        formats: ["svg", "ascii"],
      });
      const png = yield* renderSvgToPng(drawn.svg, { scale: Math.min(2, 2400 / Math.max(drawn.width, drawn.height)) });
      const body = {
        title: drawn.title.slice(0, 300),
        description: (notes.eyebrow ?? (drawn.engine === "mermaid-fallback" ? "" : describe(drawn.svg))).slice(0, 300),
        source,
        theme: drawn.theme.name,
        mode: drawn.mode,
        // A picture that is too big to keep is left out: the page still draws the diagram
        ...(drawn.svg.length <= MAX_PICTURE ? { svg: drawn.svg } : {}),
        ...(png.length <= MAX_PICTURE ? { png: Buffer.from(png).toString("base64") } : {}),
        ...(drawn.ascii !== undefined && drawn.ascii.length <= MAX_TEXT ? { text: drawn.ascii } : {}),
      };
      const make = request(`${origin}/api/links`, CreatedSchema, { method: "POST", body }).pipe(Effect.tap(memory.set));
      const link =
        known === undefined
          ? yield* make
          : yield* request(`${origin}/api/links/${known.id}`, Schema.Unknown, { method: "PUT", body, token: known.token }).pipe(
              Effect.as(known),
              Effect.catchIf((e) => e.status === 404 || e.status === 403, () => make),
            );
      const url = `${origin}/d/${link.id}`;
      yield* Console.log(`${link === known ? "Updated" : "Link"}: ${url}`);
      yield* Console.log(`README: [![${body.title.replace(/[[\]\\]/g, "\\$&")}](${url}.svg)](${url})`);
    }).pipe(explained),
).pipe(Command.withDescription("Put a diagram on arc-diagram-web, or update the link made from this file, and print its address"));
