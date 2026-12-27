/** Puts charts and their stylesheet into an HTML page. Running it again replaces what it put there. */
import { Effect, Schema } from "effect";
import { chartCss } from "./css.ts";
import { renderFragment } from "./render.ts";

export class SlotError extends Schema.TaggedError<SlotError>()("SlotError", { message: Schema.String }) {}

const [CSS_FROM, CSS_TO] = ["/* arc-chart */", "/* end arc-chart */"];

/** `charts` maps a slot's name to its source. The page marks the slot with `<!-- chart:name -->`. */
export const embedCharts = Effect.fn("embedCharts")(function* (page: string, charts: ReadonlyMap<string, unknown>) {
  let html = page;
  for (const [name, source] of charts) {
    const open = `<!-- chart:${name} -->`;
    const close = `<!-- end chart:${name} -->`;
    const [before, after, ...more] = html.split(open);
    if (after === undefined) return yield* new SlotError({ message: `the page has no slot for ${name}. Put ${open} where the chart goes.` });
    if (more.length > 0) return yield* new SlotError({ message: `the page has ${more.length + 1} slots for ${name}. Copy the source under another name for the second one.` });
    const end = after.indexOf(close);
    html = `${before}${open}\n${yield* renderFragment(source, `chart-${name}`)}\n${close}${end < 0 ? after : after.slice(end + close.length)}`;
  }
  const css = `${CSS_FROM}\n${chartCss({ theme: "page", mode: "auto" })}\n${CSS_TO}`;
  const [from, to] = [html.indexOf(CSS_FROM), html.indexOf(CSS_TO)];
  if (from >= 0 && to > from) return `${html.slice(0, from)}${css}${html.slice(to + CSS_TO.length)}`;
  const style = html.indexOf("</style>");
  if (style >= 0) return `${html.slice(0, style)}${css}\n${html.slice(style)}`;
  const head = html.indexOf("</head>");
  if (head < 0) return yield* new SlotError({ message: "the page has no <style> and no </head> to put the stylesheet in." });
  return `${html.slice(0, head)}<style>\n${css}\n</style>\n${html.slice(head)}`;
});
