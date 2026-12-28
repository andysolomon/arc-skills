/** JSON source in, HTML or SVG text out. No files and no process here, so a server can call it. */
import { Effect, Schema } from "effect";
import { Head, type View } from "effect/ui";
import { Html, HtmlHead, HtmlServer } from "effect/ui/html";
import { chartCss, either, PAGE_PAINTS, paintsOf, stillCss, storyCss, type Look } from "./css.ts";
import { ChartSourceError, parseChart, type ChartSpec } from "./spec.ts";
import { MONO, SANS, THEMES } from "./themes.ts";
import { parseStory, posterOf, storyView, type StorySpec } from "./story.ts";
import { turnPoses } from "./surface.ts";
import { DEFAULT_WIDTH, figureView, stillView, type Still } from "./view.ts";

type H = Html.H<never>;
const component = (head: ReadonlyArray<HtmlHead.Entry>, view: (h: H) => View.Content<never>) =>
  Html.component({ name: "ArcSportChart", model: Schema.Struct({}), message: Schema.Never }).make({ init: () => ({}), update: ($) => $.model, head: () => head, view });

const draw = Effect.fnUntraced(function* (made: ReturnType<typeof component>) {
  const page = yield* HtmlServer.renderToHtml(made, {}, { static: true });
  // A failed view renders as nothing. An empty chart must not look like a drawn one.
  if (page.failures.length > 0) return yield* Effect.die(new Error("the chart could not be drawn", { cause: page.failures }));
  return { ...page, html: page.html.replace(/<!--\[?\]?\/[^>]*-->/g, "").trim() };
});

/** An id made of the chart itself, so the same chart always gets the same one. */
export const idOf = (source: string): string => `sc-${[...source].reduce((hash, letter) => (Math.imul(hash, 31) + letter.codePointAt(0)!) >>> 0, 7).toString(36)}`;
const styled = (svg: string, css: string) => (css === "" ? svg : svg.replace(/<svg[^>]*>/, (open) => `${open}<style>${css}</style>`));
const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** A picture's own rules: what moves it, and its colours mixed from the look's, or from the page's when the look is the page's to say. */
const own = (still: Still, look?: Look): string => `${still.motion}${still.paint === undefined ? "" : look === undefined ? still.paint(PAGE_PAINTS) : either((c) => still.paint!(paintsOf(c)), look)}`;

export interface StillOptions extends Look {
  readonly width?: number;
  /** For a chart that runs: the second to draw. Without it tracks play their whole run, and a surface is seen from its own angle. */
  readonly at?: number;
}

/** One picture of a chart that is already read. */
export const svgOf = Effect.fnUntraced(function* (spec: ChartSpec, { width = DEFAULT_WIDTH, at, ...look }: StillOptions) {
  let motion = "";
  const { html } = yield* draw(component([], (h) => { const still = stillView(h, spec, width, idOf(spec.source), at); motion = own(still, look); return still.svg; }));
  return `${styled(html, `${stillCss(look)}${motion}`).replace(/<\/svg>$/, () => `<metadata>${escaped(spec.source)}</metadata></svg>`)}\n`;
});

/** One picture, with the JSON source in its metadata. */
export const renderSvg = Effect.fn("renderSvg")(function* (source: string, options: StillOptions) {
  return yield* svgOf(yield* parseChart(source), options);
});

/** The chart's markup for a page of yours: the picture and its table. Put `chartCss` on the page once. `id` keeps two copies of one chart apart. */
export const renderFigure = Effect.fn("renderFigure")(function* (source: string, options: { readonly width?: number; readonly id?: string } = {}) {
  const spec = yield* parseChart(source);
  let motion = "";
  const { html } = yield* draw(component([], (h) => { const still = stillView(h, spec, options.width ?? DEFAULT_WIDTH, options.id ?? idOf(source)); motion = own(still); return figureView(h, still); }));
  return styled(html, motion);
});

const head = (title: string, look: Look, css: string): ReadonlyArray<HtmlHead.Entry> => {
  const { light, dark } = THEMES[look.theme];
  const paper = look.mode === "dark" ? dark.paper : light.paper;
  return [
    Head.title(title),
    HtmlHead.lang("en"),
    HtmlHead.meta({ name: "viewport", content: "width=device-width, initial-scale=1" }),
    HtmlHead.meta({ name: "color-scheme", content: look.mode === "auto" ? "light dark" : look.mode }),
    HtmlHead.style(`body{margin:0;background:${paper}}${look.mode === "auto" ? `@media (prefers-color-scheme:dark){body{background:${dark.paper}}}` : ""}${css}\n${chartCss(look)}`),
  ];
};
const document = (page: { readonly htmlAttributes: string; readonly head: string; readonly bodyAttributes: string; readonly html: string }) =>
  `<!doctype html>\n<html ${page.htmlAttributes}>\n<head><meta charset="utf-8">${page.head}</head>\n<body ${page.bodyAttributes}>${page.html}</body>\n</html>\n`;

/** A page with the chart alone. A surface comes with every angle the reader can turn it to, and no script: the page's own rules show the one picked. */
export const renderPage = Effect.fn("renderPage")(function* (source: string, look: Look) {
  const spec = yield* parseChart(source);
  let motion = "";
  const id = idOf(source);
  const made = component(head(spec.title ?? "Chart", look, "main{max-width:688px;margin:0 auto;padding:16px}"), (h) => {
    const still = stillView(h, spec, DEFAULT_WIDTH, id, undefined, true);
    motion = own(still, look);
    const angles = spec.kind === "surface" ? turnPoses(spec).map((pose) => pose.angle) : [];
    return h.main.children(figureView(h, still, angles.length === 0 ? undefined : { id, angles, own: Math.max(0, angles.indexOf(spec.kind === "surface" ? spec.angle : 0)) }));
  });
  const page = yield* draw(made);
  return document({ ...page, html: styled(page.html, motion) });
});

/** One frame of a story that is already read: the picture at `at` seconds of its film, or with no time its first scene, finished. */
export const storySvgOf = Effect.fnUntraced(function* (story: StorySpec, { at, ...look }: Look & { readonly at?: number }) {
  let colours = "";
  const { html } = yield* draw(component([], (h) => {
    const frame = storyView(h, story, at ?? posterOf(story, 0), idOf(story.source), at !== undefined);
    colours = frame.paint === undefined ? "" : either((c) => frame.paint!(paintsOf(c)), look);
    return frame.svg;
  }));
  return `${styled(html, `${stillCss(look)}${storyCss(look)}${colours}`).replace(/<\/svg>$/, () => `<metadata>${escaped(story.source)}</metadata></svg>`)}\n`;
});

/** One frame of a story, with its JSON source in its metadata. */
export const renderStorySvg = Effect.fn("renderStorySvg")(function* (source: string, options: Look & { readonly at?: number }) {
  return yield* storySvgOf(yield* parseStory(source), options);
});

/** A page with each scene of a story as it ends, and under each what it shows as a table. */
export const renderStoryPage = Effect.fn("renderStoryPage")(function* (source: string, look: Look) {
  const story = yield* parseStory(source);
  const id = idOf(source);
  const colours: Array<string> = [];
  const made = component(head(story.brand ?? story.scenes[0]!.spec.title ?? "Story", look, `main{max-width:1280px;margin:0 auto;padding:16px;display:grid;gap:24px}${storyCss(look)}`), (h) =>
    h.main.children(
      ...story.scenes.map((_, i) => {
        const frame = storyView(h, story, posterOf(story, i), `${id}-${i}`, false);
        if (frame.paint !== undefined) colours.push(either((c) => frame.paint!(paintsOf(c)), look));
        return figureView(h, { svg: frame.svg, table: frame.table, motion: "" });
      }),
    ),
  );
  const page = yield* draw(made);
  return document({ ...page, head: `${page.head}<style>${colours.join("")}</style>` });
});

export interface GalleryChart {
  readonly name: string;
  readonly source: string;
}
const galleryCss = (look: Look): string => {
  const { light, dark } = THEMES[look.theme];
  const paint = (c: typeof light) => `.sg{color:${c.ink}}.sg-lede,.sg-card summary{color:${c.dim}}.sg-card{border:1px solid ${c.line}}.sg-card pre{border-top:1px solid ${c.line}}`;
  return [
    `.sg{max-width:1400px;margin:0 auto;padding:24px 16px 48px;font-family:${SANS}}.sg h1{font-size:24px;font-weight:600;margin:0 0 6px}.sg-lede{margin:0 0 24px;font-size:15px;max-width:60ch}`,
    `.sg-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr));gap:20px;align-items:start}.sg-card{border-radius:14px;padding:12px;min-width:0}`,
    `.sg-card h2{font-size:13px;font-weight:600;margin:4px 4px 8px;font-family:${MONO}}.sg-card>details{margin:8px 4px 4px}.sg-card summary{cursor:pointer;font-size:13px}`,
    `.sg-card pre{margin:8px 0 0;padding-top:8px;overflow:auto;max-height:320px;font-family:${MONO};font-size:12px;line-height:1.5}`,
    look.mode === "auto" ? `${paint(light)}@media (prefers-color-scheme:dark){${paint(dark)}}` : paint(look.mode === "dark" ? dark : light),
  ].join("");
};

/** One page with every chart given, each over its own source, to see what the tool draws and to copy from. */
export const renderGallery = Effect.fn("renderGallery")(function* (charts: ReadonlyArray<GalleryChart>, look: Look, title: string = "Sport charts") {
  const specs = yield* Effect.forEach(charts, ({ name, source }) => parseChart(source).pipe(Effect.mapError((e) => new ChartSourceError({ message: `${name}: ${e.message}` })), Effect.map((spec) => ({ name, spec }))));
  const motion: Array<string> = [];
  const made = component(head(title, look, galleryCss(look)), (h) => {
    const cards: ReadonlyArray<View.Content<never>> = specs.map(({ name, spec }, i) => {
      const still = stillView(h, spec, DEFAULT_WIDTH, `${idOf(spec.source)}-${i}`);
      motion.push(own(still, look));
      return h.section.attrs({ class: "sg-card" }).children(h.h2.children(name), figureView(h, still), h.details.children(h.summary.children("Source"), h.pre.children(spec.source.trim())));
    });
    const lede: View.Content<never> = h.p.attrs({ class: "sg-lede" }).children(`${specs.length} charts, each drawn from the JSON under it. Open "The numbers" for what a picture shows as a table.`);
    return h.main.attrs({ class: "sg" }).children(h.h1.children(title), lede, h.div.attrs({ class: "sg-grid" }).children(...cards));
  });
  const page = yield* draw(made);
  return document({ ...page, head: `${page.head}<style>${motion.join("")}</style>` });
});
