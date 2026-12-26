import { Effect, Schema } from "effect";
import { Html, HtmlServer } from "effect/ui/html";
import type { CuratedView } from "../diagrams/shared/svg.ts";
import type { RenderEngine } from "../engine.ts";
import { DiagramRenderError } from "../errors.ts";
import type { ResolvedTheme } from "../themes.ts";

export const escapeXmlText = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const sanitizeXmlComment = (value: string): string => value.replace(/-(?=-)/g, "-\\");

const stripEffectUiMarkers = (html: string): string =>
  html.replace(/<!--\[\/[^>]+-->/g, "").replace(/<!--\]\/[^>]+-->/g, "").trim();

/** Drops the `<marker>` definitions nothing in the SVG points at. */
const pruneMarkers = (svg: string): string => {
  const used = new Set(
    [...svg.matchAll(/(?:url\(#|href="#)([^)"']+)/g)].map((m) => m[1]!),
  );
  return svg.replace(/<marker\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/marker>/g, (whole, id: string) =>
    used.has(id) ? whole : "",
  );
};

/**
 * Drops dark-mode CSS rules whose classes the drawing does not use, so a simple diagram does not
 * carry rules for roles, tones and shapes it never drew. The builders emit one rule per line.
 */
const pruneCss = (css: string, svg: string): string => {
  const classes = new Set<string>();
  for (const m of svg.matchAll(/\bclass="([^"]*)"/g)) {
    for (const name of m[1]!.split(/\s+/)) if (name.length > 0) classes.add(name);
  }
  const kept = css
    .split("\n")
    .map((line) => {
      const rule = /^(\s*)([^{}]+?)\s*\{([^{}]*)\}(,?)\s*$/.exec(line);
      if (rule === null || rule[2]!.trim().startsWith("@")) return line;
      const selectors = rule[2]!.split(",").map((s) => s.trim()).filter((s) => {
        const names = [...s.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]!);
        return names.length === 0 || names.every((n) => classes.has(n));
      });
      return selectors.length === 0 ? undefined : `${rule[1]}${selectors.join(", ")} {${rule[3]}}${rule[4]}`;
    })
    .filter((line): line is string => line !== undefined);
  // A media block whose rules were all dropped leaves nothing worth keeping.
  return kept
    .join("\n")
    .replace(/@media[^{]*\{\s*\}/g, "")
    .replace(/\n{3,}/g, "\n\n");
};

export const enrichSvgAccessibilityAndSource = (
  rawSvg: string,
  meta: {
    readonly title: string;
    readonly description: string;
    readonly mermaidSource: string;
    readonly engine: RenderEngine;
    readonly embeddedCss?: string | undefined;
  },
): string => {
  const titleTag = `<title id="arc-diagram-title">${escapeXmlText(meta.title)}</title>`;
  const descTag = `<desc id="arc-diagram-desc">${escapeXmlText(meta.description)}</desc>`;
  const styleTag = meta.embeddedCss !== undefined ? `<style>${meta.embeddedCss}</style>` : "";
  const sourceComment = `\n<!-- arc-diagram-engine: ${meta.engine} -->\n<!-- arc-diagram-mermaid-source\n${sanitizeXmlComment(meta.mermaidSource)}\n-->`;

  const withA11y = rawSvg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const cleanedAttrs = attrs.includes("aria-labelledby=")
      ? attrs
      : `${attrs} aria-labelledby="arc-diagram-title arc-diagram-desc"`;
    return `<svg${cleanedAttrs}>${titleTag}${descTag}${styleTag}`;
  });

  return `${withA11y}${sourceComment}\n`;
};

/**
 * Renders a curated diagram's Effect UI view to a standalone accessible SVG string, with the
 * Mermaid source embedded and, in `--mode auto`, the dark-mode CSS.
 */
export const renderCuratedSvgString = (params: {
  readonly view: CuratedView;
  readonly engine: RenderEngine;
  readonly title: string;
  readonly description: string;
  readonly mermaidSource: string;
  readonly adaptiveDarkTheme?: ResolvedTheme | undefined;
}): Effect.Effect<string, DiagramRenderError> =>
  Effect.gen(function* () {
    const component = Html.component({
      name: params.view.componentName,
      model: Schema.Struct({}),
      message: Schema.Never,
    }).make({
      init: () => ({}),
      update: ($) => $.model,
      view: (h) => params.view.render(h),
    });
    const rendered = yield* HtmlServer.renderToHtml(component, {}, { static: true }).pipe(
      Effect.catchDefect((cause) =>
        Effect.fail(
          new DiagramRenderError({
            stage: "svg",
            message: `Effect UI SVG render failed: ${String(cause)}`,
            cause,
          }),
        ),
      ),
    );

    const svgBody = pruneMarkers(stripEffectUiMarkers(rendered.html));
    return enrichSvgAccessibilityAndSource(svgBody, {
      title: params.title,
      description: params.description,
      mermaidSource: params.mermaidSource,
      engine: params.engine,
      embeddedCss:
        params.adaptiveDarkTheme !== undefined
          ? pruneCss(params.view.darkCss(params.adaptiveDarkTheme), svgBody)
          : undefined,
    });
  });
