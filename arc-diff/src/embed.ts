/** Puts diffs and their stylesheet into an HTML page. Running it again replaces what it put there. */
import { Effect, Schema } from "effect";
import { diffCss } from "./css.ts";
import { renderFragment } from "./render.ts";
import type { RenderOptions } from "./spec.ts";

export class SlotError extends Schema.TaggedError<SlotError>()("SlotError", { message: Schema.String }) {}

const [CSS_FROM, CSS_TO] = ["/* arc-diff */", "/* end arc-diff */"];

/** `diffs` maps a slot's name to its diff source. The page marks the slot with `<!-- diff:name -->`. */
export const embedDiffs = Effect.fn("embedDiffs")(function* (
  page: string,
  diffs: ReadonlyMap<string, string>,
  options: RenderOptions = {},
) {
  let html = page;
  for (const [name, source] of diffs) {
    const open = `<!-- diff:${name} -->`;
    const close = `<!-- end diff:${name} -->`;
    const [before, after, ...more] = html.split(open);
    if (after === undefined) {
      return yield* new SlotError({ message: `the page has no slot for ${name}. Put ${open} where the diff goes.` });
    }
    if (more.length > 0) {
      return yield* new SlotError({
        message: `the page has ${more.length + 1} slots for ${name}. Copy the source under another name for the second one.`,
      });
    }
    const end = after.indexOf(close);
    const fragment = yield* renderFragment(source, { ...options, id: `diff-${name}` });
    html = `${before}${open}\n${fragment}\n${close}${end < 0 ? after : after.slice(end + close.length)}`;
  }
  const css = `${CSS_FROM}\n${diffCss({ theme: "page", mode: "auto" })}\n${CSS_TO}`;
  const [from, to] = [html.indexOf(CSS_FROM), html.indexOf(CSS_TO)];
  if (from >= 0 && to > from) return `${html.slice(0, from)}${css}${html.slice(to + CSS_TO.length)}`;
  const style = html.indexOf("</style>");
  if (style >= 0) return `${html.slice(0, style)}${css}\n${html.slice(style)}`;
  const head = html.indexOf("</head>");
  if (head < 0) return yield* new SlotError({ message: "the page has no <style> and no </head> to put the stylesheet in." });
  return `${html.slice(0, head)}<style>\n${css}\n</style>\n${html.slice(head)}`;
});
