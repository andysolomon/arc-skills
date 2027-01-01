import { test } from "node:test";
import { NodeServices } from "@effect/platform-node";
import { Effect, type Scope } from "effect";
import fc from "fast-check";

type Live = NodeServices.NodeServices | Scope.Scope;
export const run = <A, E>(body: Effect.Effect<A, E, Live>): Promise<A> =>
  Effect.runPromise(Effect.scoped(Effect.provide(body, NodeServices.layer)));
export const it = <A, E>(name: string, body: () => Effect.Effect<A, E, Live>, skip: string | false = false) =>
  test(name, { skip }, () => run(Effect.suspend(body)).then(() => undefined));

/** Runs the check on 200 generated diffs, always the same seed. */
export const holds = <T>(values: fc.Arbitrary<T>, check: (value: T) => Effect.Effect<void, unknown>) =>
  Effect.promise(() => fc.assert(fc.asyncProperty(values, (value) => Effect.runPromise(check(value))), { seed: 20261231, numRuns: 200 }));

export const all = (pattern: RegExp, within: string) => [...within.matchAll(pattern)];

export const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");

export interface SyntheticFile {
  readonly path: string;
  readonly status: "modified" | "added" | "deleted";
  readonly context: ReadonlyArray<string>;
  readonly dels: ReadonlyArray<string>;
  readonly adds: ReadonlyArray<string>;
}

const pathSeg = fc.stringMatching(/^[a-z][a-z0-9_-]{0,10}$/);
const filePath = fc
  .tuple(fc.array(pathSeg, { minLength: 1, maxLength: 3 }), fc.constantFrom(".ts", ".tsx", ".md", ".json", ".css"))
  .map(([segs, ext]) => `${segs.join("/")}${ext}`);

const codeLine = fc.oneof(
  fc.stringMatching(/^[a-zA-Z0-9 _.,:;()[\]{}=+\-*/'"]{0,60}$/),
  fc.constantFrom(
    "const total = items.reduce((a, b) => a + b, 0);",
    "if (x < 10 && y > 2) return `<ok & \"safe\">`;",
    "\tconst greeting = 'こんにちは世界';",
    "export const LONG_TOKEN_IDENTIFIER_WITHOUT_SPACES_0123456789_ABCDEFGHIJKLMNOPQRSTUVWXYZ_END = true;",
    "",
  ),
);

const syntheticFile: fc.Arbitrary<SyntheticFile> = fc
  .record({
    path: filePath,
    status: fc.constantFrom<"modified" | "added" | "deleted">("modified", "added", "deleted"),
    context: fc.array(codeLine, { minLength: 0, maxLength: 2 }),
    dels: fc.array(codeLine, { minLength: 0, maxLength: 8 }),
    adds: fc.array(codeLine, { minLength: 0, maxLength: 8 }),
  })
  .map((f) => {
    if (f.status === "added") return { ...f, context: [], dels: [], adds: f.adds.length > 0 ? f.adds : ["export const created = 1;"] };
    if (f.status === "deleted") return { ...f, context: [], adds: [], dels: f.dels.length > 0 ? f.dels : ["export const removed = 1;"] };
    if (f.adds.length === 0 && f.dels.length === 0) return { ...f, adds: ["return true;"] };
    return f;
  });

export const syntheticDiff = fc
  .uniqueArray(syntheticFile, { minLength: 1, maxLength: 6, selector: (f) => f.path })
  .map((files) => {
    const blocks = files.map((file) => {
      const oldCount = file.context.length + file.dels.length;
      const newCount = file.context.length + file.adds.length;
      const oldStart = file.status === "added" ? 0 : 1;
      const newStart = file.status === "deleted" ? 0 : 1;
      const header = [
        `diff --git a/${file.path} b/${file.path}`,
        ...(file.status === "added" ? ["new file mode 100644"] : file.status === "deleted" ? ["deleted file mode 100644"] : []),
        `--- ${file.status === "added" ? "/dev/null" : `a/${file.path}`}`,
        `+++ ${file.status === "deleted" ? "/dev/null" : `b/${file.path}`}`,
        `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`,
      ];
      const body = [
        ...file.context.map((l) => ` ${l}`),
        ...file.dels.map((l) => `-${l}`),
        ...file.adds.map((l) => `+${l}`),
      ];
      return [...header, ...body].join("\n");
    });
    return { files, source: `${blocks.join("\n")}\n` };
  });
