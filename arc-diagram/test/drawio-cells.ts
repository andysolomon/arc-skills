/** Reads a generated draw.io file back, for tests to compare with the layout it came from. */
import assert from "node:assert/strict";
import { Resvg } from "@resvg/resvg-js";

export interface DrawioCell {
  readonly kind: "vertex" | "edge";
  readonly parent: string;
  readonly source: string | undefined;
  readonly target: string | undefined;
  readonly style: string;
  readonly x: number;
  readonly y: number;
  /** The label's HTML. */
  readonly html: string;
  /** An edge's loose ends, and its label's offset from the middle of the line. */
  readonly points: Readonly<Record<string, { readonly x: number; readonly y: number }>>;
}

export const decodeXml = (v: string): string =>
  v.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");

/** The shapes and connectors of an mxfile, by id. Fails on malformed XML or a repeated id. */
export const drawioCells = (xml: string): ReadonlyMap<string, DrawioCell> => {
  // resvg parses strictly, so wrapping the file in an <svg> checks that it is well formed.
  new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><metadata>${xml}</metadata></svg>`, { font: { loadSystemFonts: false } });
  const out = new Map<string, DrawioCell>();
  for (const [, attrs, body] of xml.matchAll(/<mxCell ((?:[\w]+="[^"]*" ?)+)>(.*?)<\/mxCell>/g)) {
    const attr = (name: string) => new RegExp(`(?:^| )${name}="([^"]*)"`).exec(attrs!)?.[1];
    const geo = /^<mxGeometry x="([^"]*)" y="([^"]*)"/.exec(body!);
    const id = attr("id")!;
    assert.ok(!out.has(id), `draw.io id ${id} is used twice`);
    out.set(id, {
      kind: attr("edge") === "1" ? "edge" : "vertex",
      parent: attr("parent")!,
      source: attr("source"),
      target: attr("target"),
      style: attr("style") ?? "",
      x: Number(geo?.[1] ?? 0),
      y: Number(geo?.[2] ?? 0),
      html: decodeXml(attr("value") ?? ""),
      points: Object.fromEntries(
        [...body!.matchAll(/<mxPoint x="([^"]*)" y="([^"]*)" as="([^"]*)"/g)].map(([, x, y, as]) => [as, { x: Number(x), y: Number(y) }]),
      ),
    });
  }
  return out;
};
