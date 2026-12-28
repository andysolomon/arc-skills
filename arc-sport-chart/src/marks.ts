/** The marks every drawing shares: text, a mark's shape in its side's colour, a ground with its lines, and the key under a chart. */
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { Frame } from "./frame.ts";
import { round, widthOf, wrap } from "./numbers.ts";
import type { Ground, Shape, Side } from "./spec.ts";
import type { Pt } from "./surfaces.ts";

export type H = Html.H<never>;
export type Mark = View.Content<never>;
export type Marks = ReadonlyArray<Mark>;
/** What a drawing returns: its marks, where they end, and the same numbers as a table. */
export interface Drawn {
  readonly marks: Marks;
  readonly bottom: number;
}
export interface Area {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}
export interface Table {
  readonly head: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<ReadonlyArray<string>>;
}

export const n = (value: number, places = 1): string => `${round(value, places)}`;

export const words = (h: H, className: string, x: number, y: number, content: string, anchor = "start"): Mark =>
  h.svgText.attrs({ class: className, x: n(x), y: n(y), "text-anchor": anchor }).children(content);

/** How a mark takes its side's colour: `f` fills, `o` strokes, `h` fills with no edge. A side with a colour of its own carries it; the others take their tone from the theme. */
export const paint = (kind: "f" | "o" | "h", side: Side | "ink" | undefined, more = "") => {
  const className = `sc-${kind}${more === "" ? "" : ` ${more}`}`;
  if (side === "ink") return { class: `${className} sc-t-ink` };
  if (side?.color === undefined) return { class: `${className} sc-t-${side?.tone ?? "s1"}` };
  return kind === "o" ? { class: className, stroke: side.color } : { class: className, fill: side.color };
};

const points = (list: ReadonlyArray<Pt>): string => list.map(([x, y]) => `${n(x)},${n(y)}`).join(" ");

/** A result's shape, centred on 0,0. Outcome is shape and side is colour, so neither needs the other to be read. */
export const glyph = (h: H, shape: Shape, r: number, side: Side | "ink" | undefined): Mark => {
  switch (shape) {
    case "dot": return h.circle.attrs({ ...paint("f", side), r: n(r) });
    case "ring": return h.circle.attrs({ ...paint("o", side, "sc-ring"), r: n(r - 1) });
    case "star": return h.polygon.attrs({ ...paint("f", side), points: points(Array.from({ length: 10 }, (_, i): Pt => { const [a, far] = [((i * 36 - 90) * Math.PI) / 180, i % 2 === 0 ? r * 1.5 : r * 0.62]; return [far * Math.cos(a), far * Math.sin(a)]; })) });
    case "cross": return h.path.attrs({ ...paint("o", side), d: `M${n(-r * 0.8)} ${n(-r * 0.8)}L${n(r * 0.8)} ${n(r * 0.8)}M${n(-r * 0.8)} ${n(r * 0.8)}L${n(r * 0.8)} ${n(-r * 0.8)}` });
    case "diamond": return h.polygon.attrs({ ...paint("f", side), points: points([[0, -r * 1.25], [r * 1.25, 0], [0, r * 1.25], [-r * 1.25, 0]]) });
    case "square": return h.rect.attrs({ ...paint("f", side), x: n(-r * 0.9), y: n(-r * 0.9), width: n(r * 1.8), height: n(r * 1.8), rx: "1" });
  }
};
export const at = (h: H, className: string, [x, y]: Pt, ...children: Marks): Mark => h.g.attrs({ class: className, transform: `translate(${n(x)} ${n(y)})` }).children(...children);

/** The box two spots of a ground span, as a `rect` takes it. */
export const boxOf = (f: Frame, a: Pt, b: Pt) => {
  const [[ax, ay], [bx, by]] = [f.place(a), f.place(b)];
  return { x: n(Math.min(ax, bx)), y: n(Math.min(ay, by)), width: n(Math.abs(bx - ax)), height: n(Math.abs(by - ay)) };
};

/** The edge of the drawn part of a ground. A corner is round where it is a corner of the ground itself, as on a rink, and square where the view cuts the ground. */
export const outline = ({ surface, x0, x1, y0, y1 }: Ground, f: Frame): string => {
  const corners: ReadonlyArray<Pt> = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const toward = (from: Pt, to: Pt, by: number): Pt => { const long = Math.hypot(to[0] - from[0], to[1] - from[1]); return [from[0] + ((to[0] - from[0]) / long) * by, from[1] + ((to[1] - from[1]) / long) * by]; };
  const at = (p: Pt) => { const [x, y] = f.place(p); return `${n(x, 2)} ${n(y, 2)}`; };
  const r = n(surface.corner * f.scale, 2);
  const steps = corners.map((corner, i) => {
    const round = surface.corner > 0 && (corner[0] <= 0 || corner[0] >= surface.length);
    return round ? `${at(toward(corner, corners[(i + 3) % 4]!, surface.corner))}A${r} ${r} 0 0 1 ${at(toward(corner, corners[(i + 1) % 4]!, surface.corner))}` : at(corner);
  });
  return `M${steps.join("L")}Z`;
};

/**
 * A ground: `under` is its surface, `lines` its markings, and `clip` keeps what is drawn on it inside the view.
 * A chart puts its own marks between or above the two.
 */
export const drawGround = (h: H, ground: Ground, f: Frame, id: string): { readonly under: Marks; readonly lines: Marks; readonly clip: string } => {
  const { surface } = ground;
  const d = outline(ground, f);
  const clip = `url(#${id}-view)`;
  const lineClass = (w?: "bold" | "faint") => `sc-l${w === undefined ? "" : ` sc-l-${w}`}`;
  const drawn = surface.prims.map((p): Mark => {
    switch (p.t) {
      case "line": { const [[x1, y1], [x2, y2]] = [f.place(p.a), f.place(p.b)]; return h.line.attrs({ class: lineClass(p.w), x1: n(x1), y1: n(y1), x2: n(x2), y2: n(y2) }); }
      case "box": return h.rect.attrs({ class: p.filled ? "sc-zone" : "sc-l", ...boxOf(f, p.a, p.b) });
      case "ring": { const [cx, cy] = f.place(p.c); return h.circle.attrs({ class: "sc-l", cx: n(cx), cy: n(cy), r: n(p.r * f.scale) }); }
      case "spot": { const [cx, cy] = f.place(p.c); return h.circle.attrs({ class: "sc-spot", cx: n(cx), cy: n(cy), r: "2" }); }
      case "arc": {
        const end = (degrees: number) => f.place([p.c[0] + p.r * Math.cos((degrees * Math.PI) / 180), p.c[1] + p.r * Math.sin((degrees * Math.PI) / 180)]);
        const [[ax, ay], [bx, by], r] = [end(p.from), end(p.to), n(p.r * f.scale)];
        return h.path.attrs({ class: p.filled ? "sc-zone sc-l" : "sc-l", d: `M${n(ax)} ${n(ay)}A${r} ${r} 0 ${p.to - p.from > 180 ? 1 : 0} 1 ${n(bx)} ${n(by)}${p.filled ? "Z" : ""}` });
      }
      case "ticks": {
        const [[x1, y1], [x2, y2]] = [f.place(p.a), f.place(p.b)];
        return h.line.attrs({ class: "sc-tick", x1: n(x1), y1: n(y1), x2: n(x2), y2: n(y2), "stroke-width": n(p.long * f.scale), "stroke-dasharray": `1 ${n(p.every * f.scale - 1, 4)}` });
      }
      case "word": {
        const [[x, y], [along, across]] = [f.place(p.at), p.nudge ?? [0, 0]];
        const [dx, dy, lead] = ground.up ? [across, -along, across] : [along, across, along];
        return words(h, "sc-word", x + dx, y + dy + 4, p.text, lead > 0 ? "start" : lead < 0 ? "end" : "middle");
      }
    }
  });
  return {
    clip,
    under: [
      h.clipPath.attrs({ id: `${id}-view` }).children(h.path.attrs({ d })),
      h.path.attrs({ class: "sc-turf", d, "data-ground": `${surface.name} ${n(ground.x0, 4)} ${n(ground.x1, 4)} ${n(ground.y0, 4)} ${n(ground.y1, 4)} ${ground.up ? "up" : "across"}`, "data-box": `${n(f.left, 4)} ${n(f.top, 4)} ${n(f.width, 4)} ${n(f.height, 4)}` }),
    ],
    lines: [h.g.attrs({ "clip-path": clip }).children(...drawn), h.path.attrs({ class: "sc-edge", d })],
  };
};

export interface KeyItem {
  readonly name: string;
  /** Draws the item's sign, centred on the spot. */
  readonly sign: (x: number, y: number) => Mark;
}
/** Signs with their names, on as many lines as they need. */
export const key = (h: H, items: ReadonlyArray<KeyItem>, { left, right, top }: Area): Drawn => {
  const marks: Array<Mark> = [];
  let [x, y] = [left, top];
  for (const { name, sign } of items) {
    const lines = wrap(name, 13, right - left - 20);
    const wide = 20 + Math.max(...lines.map((text) => widthOf(text, 13)));
    if (x > left && x + wide > right) [x, y] = [left, y + 20];
    marks.push(sign(x + 6, y + 7));
    for (const [i, text] of lines.entries()) marks.push(words(h, "sc-dim sc-small", x + 20, y + 11 + i * 18, text));
    if (lines.length > 1) [x, y] = [left, y + lines.length * 18 + 2];
    else x += wide + 18;
  }
  return { marks, bottom: items.length === 0 ? top - 12 : x === left ? y - 4 : y + 16 };
};

export const sideSign = (h: H, side: Side): KeyItem => ({ name: side.name, sign: (x, y) => h.rect.attrs({ ...paint("h", side), x: n(x - 5.5), y: n(y - 5.5), width: "11", height: "11", rx: "2" }) });
export const shapeSign = (h: H, [result, shape]: readonly [string, Shape]): KeyItem => ({ name: result, sign: (x, y) => at(h, "sc-sign", [x, y], glyph(h, shape, 4.5, "ink")) });
