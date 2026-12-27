/** The table as one self-contained page with no script, built with Effect UI. */
import { Effect, Schema } from "effect";
import { Head } from "effect/ui";
import { Html, HtmlHead, HtmlServer } from "effect/ui/html";
import type { Table } from "./tally.ts";

const CSS = `:root { color-scheme: light dark; --line: light-dark(#d9d9de, #3a3a40); --soft: light-dark(#5c5c66, #a5a5b0); --alarm: light-dark(#a8260f, #ff9d85); }
body { margin: 0 auto; max-width: 72rem; padding: 1.5rem 1rem; font: 1rem/1.5 system-ui, sans-serif; background: light-dark(#fff, #17171a); color: light-dark(#1b1b1f, #ececf0); }
h1 { font-size: 1.375rem; margin: 0 0 1rem; overflow-wrap: anywhere; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; font-size: 0.875rem; font-variant-numeric: tabular-nums; }
th, td { padding: 0.5rem 1rem 0.5rem 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; white-space: nowrap; }
thead th { color: var(--soft); font-weight: 500; }
tbody th { font-weight: 600; }
p, ul { max-width: 65ch; color: var(--soft); }
ul { padding-left: 1.25rem; overflow-wrap: anywhere; }
.alarm { color: var(--alarm); }`;

export interface ReportProps {
  readonly title: string;
  readonly about: string;
  readonly table: Table;
}

const report = ({ title, about, table }: ReportProps) =>
  Html.component({ name: "EvalReport", model: Schema.Struct({}), message: Schema.Never }).make({
    init: () => ({}),
    update: ($) => $.model,
    head: () => [Head.title(`${title} · eval`), HtmlHead.lang("en"), HtmlHead.meta({ name: "viewport", content: "width=device-width, initial-scale=1" }), HtmlHead.style(CSS)],
    view: (h) =>
      h.main.children(
        h.h1(title),
        h.div.class("scroll").attrs({ tabindex: "0", role: "region", "aria-label": "Results" }).children(
          h.table.children(
            h.thead(h.tr.children(table.head.map((name) => h.th.attrs({ scope: "col" }).children(name)))),
            h.tbody.children(table.rows.map((cells) => h.tr.children(cells.map((cell, i) => (i === 0 ? h.th.attrs({ scope: "row" }).children(cell) : h.td(cell)))))),
          ),
        ),
        h.p(about),
        h.ul.children(table.notes.map((note) => (/^(BROKEN|UNEVEN|WARN) /.test(note) ? h.li.class("alarm").children(note) : h.li(note)))),
      ),
  });

export const reportPage = Effect.fn("reportPage")(function* (props: ReportProps) {
  const page = yield* HtmlServer.renderToHtml(report(props), {}, { static: true });
  const body = page.html.replace(/<!--\[?\]?\/[^>]*-->/g, "");
  return `<!doctype html>\n<html ${page.htmlAttributes}>\n<head><meta charset="utf-8">${page.head}</head>\n<body ${page.bodyAttributes}>${body}</body>\n</html>\n`;
});
