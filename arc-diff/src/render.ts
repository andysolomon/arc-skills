/** Unified diff source in, HTML or SVG text out. No files and no process here, so a server can call it. */
import { Effect, Schema } from "effect";
import { Head, type View } from "effect/ui";
import { Html, HtmlHead, HtmlServer } from "effect/ui/html";
import { diffCss, type Look } from "./css.ts";
import { parseDiff } from "./parse.ts";
import type { DiffSpec, RenderOptions } from "./spec.ts";
import { stillCss, stillView } from "./still.ts";
import { THEMES, type Mode, type Palette, type ThemeName } from "./themes.ts";
import { diffView } from "./view.ts";

type H = Html.H<never>;
const component = (head: ReadonlyArray<HtmlHead.Entry>, view: (h: H) => View.Content<never>) =>
  Html.component({ name: "ArcDiff", model: Schema.Struct({}), message: Schema.Never }).make({
    init: () => ({}),
    update: ($) => $.model,
    head: () => head,
    view,
  });

const draw = Effect.fnUntraced(function* (made: ReturnType<typeof component>) {
  const page = yield* HtmlServer.renderToHtml(made, {}, { static: true });
  if (page.failures.length > 0) return yield* Effect.die(new Error("the diff could not be drawn", { cause: page.failures }));
  return { ...page, html: page.html.replace(/<!--\[?\]?\/[^>]*-->/g, "").trim() };
});

const idOf = ({ source }: DiffSpec): string =>
  `diff-${[...source].reduce((hash, ch) => (Math.imul(hash, 31) + ch.codePointAt(0)!) >>> 0, 7).toString(36)}`;

/** The diff's markup. Put `diffCss` on the page once. `id` keeps two copies of one diff apart. */
export const renderFragment = Effect.fn("renderFragment")(function* (
  source: string,
  options: RenderOptions & { readonly id?: string | undefined } = {},
) {
  const spec = yield* parseDiff(source);
  return (yield* draw(component([], (h) => diffView(h, spec, options.id ?? idOf(spec), options)))).html;
});

const pageCss = (base: Palette, dark: Palette | undefined, framed: boolean) => {
  const frameRule = framed
    ? `.ad-shell{background:${base.paper2};border:1px solid ${base.line};border-radius:12px;padding:20px}`
    : "";
  const darkRule =
    dark === undefined
      ? ""
      : `@media (prefers-color-scheme:dark){body{background:${dark.paper}}${framed ? `.ad-shell{background:${dark.paper2};border-color:${dark.line}}` : ""}}`;
  return `body{margin:0;background:${base.paper}}main{max-width:940px;margin:0 auto;padding:28px 16px 48px}.ad-title{font-family:var(--ad-serif);font-size:clamp(1.35rem,2vw + .65rem,1.75rem);font-weight:400;letter-spacing:-.02em;line-height:1.2}${frameRule}${darkRule}`;
};

/** A standalone HTML page with the diff, Newsreader editorial title, and collapsible raw diff footer. */
export const renderPage = Effect.fn("renderPage")(function* (
  source: string,
  look: Look & { readonly theme: ThemeName } & RenderOptions,
) {
  const spec = yield* parseDiff(source);
  const { light, dark } = THEMES[look.theme];
  const base = look.mode === "dark" ? dark : light;
  const title = look.title ?? spec.title ?? "Git diff";
  const made = component(
    [
      Head.title(title),
      HtmlHead.lang("en"),
      HtmlHead.meta({ name: "viewport", content: "width=device-width, initial-scale=1" }),
      HtmlHead.meta({ name: "color-scheme", content: look.mode === "auto" ? "light dark" : look.mode }),
      HtmlHead.style(`${pageCss(base, look.mode === "auto" ? dark : undefined, look.framed === true)}\n${diffCss(look)}`),
    ],
    (h) => h.main.children(h.div.class("ad-shell").children(diffView(h, spec, idOf(spec), look, true))),
  );
  const page = yield* draw(made);
  return `<!doctype html>\n<html ${page.htmlAttributes}>\n<head><meta charset="utf-8">${page.head}</head>\n<body ${page.bodyAttributes}>${page.html}</body>\n</html>\n`;
});

/** One still SVG picture, `width` units wide, with the original diff source in its metadata. */
export const renderSvg = Effect.fn("renderSvg")(function* (
  source: string,
  look: { readonly theme: ThemeName; readonly mode: Mode; readonly width?: number | undefined } & RenderOptions,
) {
  const spec = yield* parseDiff(source);
  const { light, dark } = THEMES[look.theme];
  const { html } = yield* draw(component([], (h) => stillView(h, spec, look.width ?? 720, look)));
  const css = stillCss({ palette: look.mode === "dark" ? dark : light, dark: look.mode === "auto" ? dark : undefined });
  const kept = spec.source.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `${html.replace(/^<svg[^>]*>/, (open) => `${open}<style>${css}</style>`).replace(/<\/svg>$/, () => `<metadata>${kept}</metadata></svg>`)}\n`;
});
