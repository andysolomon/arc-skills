/** Mermaid source in, HTML or SVG text out. No files and no process here, so a server can call it. */
import { Effect, Schema } from "effect";
import { Head, type View } from "effect/ui";
import { Html, HtmlHead, HtmlServer } from "effect/ui/html";
import { chartCss, type Look } from "./css.ts";
import { parseChart } from "./mermaid.ts";
import type { ChartSpec } from "./spec.ts";
import { stillCss, stillView } from "./still.ts";
import { THEMES, type Mode, type ThemeName } from "./themes.ts";
import { chartView } from "./view.ts";

type H = Html.H<never>;
const component = (head: ReadonlyArray<HtmlHead.Entry>, view: (h: H) => View.Content<never>) =>
  Html.component({ name: "ArcChart", model: Schema.Struct({}), message: Schema.Never }).make({ init: () => ({}), update: ($) => $.model, head: () => head, view });

const draw = Effect.fnUntraced(function* (made: ReturnType<typeof component>) {
  const page = yield* HtmlServer.renderToHtml(made, {}, { static: true });
  // A failed view renders as nothing. An empty chart must not look like a drawn one.
  if (page.failures.length > 0) return yield* Effect.die(new Error("the chart could not be drawn", { cause: page.failures }));
  return { ...page, html: page.html.replace(/<!--\[?\]?\/[^>]*-->/g, "").trim() };
});

/** An id made of the chart itself, so the same chart always gets the same one. */
const idOf = ({ source }: ChartSpec): string => `chart-${[...source].reduce((hash, letter) => (Math.imul(hash, 31) + letter.codePointAt(0)!) >>> 0, 7).toString(36)}`;

/** The chart's markup. Put `chartCss` on the page once. `id` keeps two copies of one chart apart. */
export const renderFragment = Effect.fn("renderFragment")(function* (source: string, id?: string) {
  const spec = yield* parseChart(source);
  return (yield* draw(component([], (h) => chartView(h, spec, id ?? idOf(spec))))).html;
});

const pageCss = (paper: string, dark: string | undefined) =>
  `body{margin:0;background:${paper}}main{max-width:820px;margin:0 auto;padding:24px 16px}${dark === undefined ? "" : `@media (prefers-color-scheme:dark){body{background:${dark}}}`}`;

/** A page with the chart alone. */
export const renderPage = Effect.fn("renderPage")(function* (source: string, look: Look & { readonly theme: ThemeName }) {
  const spec = yield* parseChart(source);
  const { light, dark } = THEMES[look.theme];
  const made = component(
    [
      Head.title(spec.title ?? "Chart"),
      HtmlHead.lang("en"),
      HtmlHead.meta({ name: "viewport", content: "width=device-width, initial-scale=1" }),
      HtmlHead.meta({ name: "color-scheme", content: look.mode === "auto" ? "light dark" : look.mode }),
      HtmlHead.style(`${pageCss(look.mode === "dark" ? dark.paper : light.paper, look.mode === "auto" ? dark.paper : undefined)}\n${chartCss(look)}`),
    ],
    (h) => h.main.children(chartView(h, spec, idOf(spec))),
  );
  const page = yield* draw(made);
  return `<!doctype html>\n<html ${page.htmlAttributes}>\n<head><meta charset="utf-8">${page.head}</head>\n<body ${page.bodyAttributes}>${page.html}</body>\n</html>\n`;
});

/** One still picture, `width` units wide, with the Mermaid source in its metadata. */
export const renderSvg = Effect.fn("renderSvg")(function* (source: string, look: { readonly theme: ThemeName; readonly mode: Mode; readonly width?: number }) {
  const spec = yield* parseChart(source);
  const { light, dark } = THEMES[look.theme];
  const { html } = yield* draw(component([], (h) => stillView(h, spec, look.width ?? 640)));
  const css = stillCss({ palette: look.mode === "dark" ? dark : light, dark: look.mode === "auto" ? dark : undefined });
  const kept = spec.source.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `${html.replace(/^<svg[^>]*>/, (open) => `${open}<style>${css}</style>`).replace(/<\/svg>$/, () => `<metadata>${kept}</metadata></svg>`)}\n`;
});
