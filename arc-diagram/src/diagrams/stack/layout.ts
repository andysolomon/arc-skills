import { renameLegend, type LegendOptions } from "../shared/legend.ts";
import type { Point } from "../shared/drawio.ts";
import { boldTextWidth, estimateTextWidth, isWideChar, snap4 } from "../shared/text.ts";
import type { ActorRole } from "../../themes.ts";
import type { Rect } from "../flowchart/layout.ts";
import type { StackLayer, StackModel, StackPart } from "./model.ts";

/**
 * A plate is a square seen from above a corner, twice as wide as it is deep. Places on it are
 * `u` and `v`, from 0 at the far corner to 1 at the near one.
 */
const MARGIN = 32;
/** Half of a plate's width and of its depth on the page. */
export const PLATE = { half: 140, depth: 70, corner: 0.09 };
/** From the bottom of a plate to the top of the next. All but the far sixth of the lower one shows. */
const CLEAR = 120;
const THICKNESS = { plain: 14, least: 5, most: 40 };
/** Shares of the plate's side, and of a block's place on it. */
const BLOCK = { area: 0.64, fill: 0.68, height: 0.22, corner: 0.1 };
const LEADER = { gap: 8, length: 32 };
export const TAG = { size: 10, lineHeight: 16, spacing: 0.1, chars: 34 };
export const NAME = { size: 16, lineHeight: 20, chars: 26 };
export const SUB = { size: 11, lineHeight: 16, chars: 36, gap: 2 };
const LEGEND_MIN_ROW = 480;

/** A flat block: a square with rounded corners, some height, and three sides that show. */
export interface Solid {
  /** The middle of its top. */
  readonly center: Point;
  /** Half its width. Its depth is half of that. */
  readonly half: number;
  readonly height: number;
  /** Radius of its corners, as a share of its side. */
  readonly corner: number;
}

export interface PlacedPart {
  readonly part: StackPart;
  readonly solid: Solid;
}

export interface TextRow {
  readonly kind: "tag" | "name" | "sub" | "part";
  readonly text: string;
  /** Where the row is. Its text starts at the left. */
  readonly box: Rect;
}

export interface PlacedLayer {
  readonly layer: StackLayer;
  readonly solid: Solid;
  /** From the far corner to the near one, the order to draw them in. */
  readonly parts: ReadonlyArray<PlacedPart>;
  readonly leader: { readonly from: Point; readonly to: Point };
  readonly text: ReadonlyArray<TextRow>;
}

export interface PlacedStackLink {
  readonly index: number;
  readonly from: string;
  readonly to: string;
  /** Down the left and the right corners of the two plates. */
  readonly guides: ReadonlyArray<readonly [Point, Point]>;
}

export interface StackLegendItem {
  readonly kind: "focal" | "part" | "size" | Extract<ActorRole, "optional" | "external">;
  readonly label: string;
  readonly x: number;
  readonly y: number;
}

export interface StackLayout {
  readonly width: number;
  readonly height: number;
  /** From the top down. Plates are drawn from the last to the first. */
  readonly layers: ReadonlyArray<PlacedLayer>;
  readonly links: ReadonlyArray<PlacedStackLink>;
  readonly legend: { readonly left: number; readonly separatorY: number; readonly items: ReadonlyArray<StackLegendItem> } | undefined;
}

/** How far a solid's left and right corners are from its middle: rounding cuts their tips. */
export const reach = (s: Solid): number => s.half * (1 - s.corner / 2);

/** Around a solid as drawn. */
export const solidBox = (s: Solid): Rect => {
  const [x, y] = [reach(s), reach(s) / 2];
  return { x: s.center.x - x, y: s.center.y - y, width: 2 * x, height: 2 * y + s.height };
};

/**
 * The parts in rows on their plate, about as many to a row as there are rows, the first at the near
 * corner. A row that isn't full is the far one, so its gap is where the plate above comes closest.
 */
const placeParts = (parts: ReadonlyArray<StackPart>, plate: Solid): ReadonlyArray<PlacedPart> => {
  const columns = Math.ceil(Math.sqrt(parts.length));
  const rows = Math.ceil(parts.length / columns);
  const step = BLOCK.area / Math.max(columns, 3);
  return parts
    .map((part, i): PlacedPart => {
      const u = 0.5 + step * ((columns - 1) / 2 - (i % columns));
      const v = 0.5 + step * ((rows - 1) / 2 - Math.floor(i / columns));
      const half = step * BLOCK.fill * plate.half;
      const height = step * BLOCK.height * plate.half;
      const center = { x: plate.center.x + (u - v) * plate.half, y: plate.center.y + (u + v - 1) * (plate.half / 2) - height };
      return { part, solid: { center, half, height, corner: BLOCK.corner } };
    })
    .sort((a, b) => a.solid.center.y - b.solid.center.y || a.solid.center.x - b.solid.center.x);
};

/** The room text takes in a row, in Latin characters. */
const roomOf = (text: string): number => [...text].reduce((n, ch) => n + (isWideChar(ch.codePointAt(0)!) ? 2 : 1), 0);

/**
 * Where a word too long for a row may go on to the next, the best places first: after a slash,
 * after other punctuation, then between the words of a camelCase name.
 */
const BREAKS = [/(?<=[/\\])/u, /(?<=[._:;,=&?#@|+~-])/u, /(?<=[\p{Ll}\p{N}])(?=\p{Lu})/u];
const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** A word in pieces that each fit a row. One that fits is left whole. */
const piecesOf = (word: string, room: number, level = 0): ReadonlyArray<string> => {
  if (roomOf(word) <= room) return [word];
  const at = BREAKS[level];
  if (at !== undefined) return word.split(at).flatMap((piece) => piecesOf(piece, room, level + 1));
  // No good place is left, as in a hash or a name in Japanese: break between any two characters
  const pieces: Array<string> = [];
  let piece = "";
  for (const { segment } of characters.segment(word)) {
    if (piece !== "" && roomOf(piece + segment) > room) {
      pieces.push(piece);
      piece = segment;
    } else piece += segment;
  }
  return [...pieces, piece];
};

/**
 * Breaks text into rows with room for `room` Latin characters, at spaces where it can. A path or a
 * name with no spaces would make the whole picture as wide as it is, so it is broken too.
 */
export const wrapRows = (text: string, room: number): ReadonlyArray<string> => {
  const rows: Array<string> = [];
  let row = "";
  for (const word of text.split(/\s+/).filter((w) => w !== "")) {
    piecesOf(word, room).forEach((piece, k) => {
      const joined = row === "" ? piece : `${row}${k === 0 ? " " : ""}${piece}`;
      if (row === "" || roomOf(joined) <= room) row = joined;
      else {
        rows.push(row);
        row = piece;
      }
    });
  }
  return row === "" ? [text] : [...rows, row];
};

const rowsOf = (layer: StackLayer): ReadonlyArray<Omit<TextRow, "box"> & { readonly width: number; readonly height: number }> => {
  const mono = (kind: "sub" | "part", text: string) =>
    text === "" ? [] : wrapRows(text, SUB.chars).map((line) => ({ kind, text: line, width: estimateTextWidth(line, SUB.size), height: SUB.lineHeight }));
  return [
    ...(layer.tag !== undefined ? wrapRows(layer.tag, TAG.chars) : []).map((text) => ({ kind: "tag" as const, text, width: estimateTextWidth(text, TAG.size, 0.62, TAG.spacing), height: TAG.lineHeight })),
    ...wrapRows(layer.label, NAME.chars).map((text) => ({ kind: "name" as const, text, width: boldTextWidth(text, NAME.size), height: NAME.lineHeight })),
    ...mono("sub", [layer.sublabel, layer.size?.text].filter((t) => t !== undefined && t !== "").join(" · ")),
    ...mono("part", layer.parts.map((p) => p.label).join(", ")),
  ];
};

export const layoutStack = (model: StackModel, options: LegendOptions = {}): StackLayout => {
  const most = Math.max(...model.layers.map((l) => l.size?.value ?? 0));
  // By the square root, so that one very large layer doesn't leave the others all as thin as each other
  const thicknessOf = (l: StackLayer): number =>
    most === 0 ? THICKNESS.plain : Math.max(THICKNESS.least, Math.round(Math.sqrt((l.size?.value ?? 0) / most) * THICKNESS.most));

  const cx = MARGIN + PLATE.half;
  const textX = cx + PLATE.half + LEADER.gap + LEADER.length + 12;
  /** The lowest that anything above has reached, plates and text apart. */
  let plateEnd = MARGIN - CLEAR + PLATE.depth;
  let textEnd = 0;
  const layers = model.layers.map((layer): PlacedLayer => {
    const height = thicknessOf(layer);
    const rows = rowsOf(layer);
    // The line from the plate meets the middle of the name's first row
    const over = rows.filter((r) => r.kind === "tag").length * TAG.lineHeight + NAME.lineHeight / 2;
    const y = snap4(Math.max(plateEnd + CLEAR, textEnd + 16 + over - height / 2));
    const solid: Solid = { center: { x: cx, y }, half: PLATE.half, height, corner: PLATE.corner };
    const middle = y + height / 2;
    let at = middle - over;
    const text = rows.map(({ kind, text, width, height }, i): TextRow => {
      if (kind !== "name" && rows[i - 1]?.kind === "name") at += SUB.gap;
      const box = { x: textX, y: at, width, height };
      at += height;
      return { kind, text, box };
    });
    plateEnd = y + height;
    textEnd = at;
    const from = { x: cx + reach(solid), y: middle };
    return { layer, solid, parts: layer.motif === undefined ? placeParts(layer.parts, solid) : [], leader: { from, to: { x: textX - 12, y: middle } }, text };
  });

  const links = model.links.map((l, i): PlacedStackLink => {
    const [upper, lower] = [layers[i]!.solid, layers[i + 1]!.solid];
    return {
      ...l,
      guides: [-1, 1].map((side) => {
        const x = cx + side * reach(upper);
        return [{ x, y: upper.center.y + upper.height }, { x, y: lower.center.y }] as const;
      }),
    };
  });

  let width = snap4(Math.max(...layers.flatMap((l) => l.text.map((r) => r.box.x + r.box.width))) + MARGIN);
  let height = snap4(Math.max(plateEnd + PLATE.depth, textEnd) + MARGIN);

  const has = (role: ActorRole): boolean => model.layers.some((l) => l.role === role);
  const entries: ReadonlyArray<Pick<StackLegendItem, "kind" | "label">> = [
    ...(has("focal") || model.layers.some((l) => l.parts.some((p) => p.focal)) ? [{ kind: "focal" as const, label: "Focal" }] : []),
    ...(layers.some((l) => l.parts.length > 0) ? [{ kind: "part" as const, label: "Part" }] : []),
    ...(most > 0 ? [{ kind: "size" as const, label: "Thicker is larger" }] : []),
    ...(has("optional") ? [{ kind: "optional" as const, label: "Optional" }] : []),
    ...(has("external") ? [{ kind: "external" as const, label: "External" }] : []),
  ];
  const named = renameLegend(entries, options);
  if (options.showLegend === false || named.length === 0) return { width, height, layers, links, legend: undefined };
  const separatorY = height - 16;
  const rowWidth = Math.max(width, LEGEND_MIN_ROW);
  let at = { x: MARGIN, y: separatorY + 42 };
  const items = named.map((entry): StackLegendItem => {
    const own = 44 + estimateTextWidth(entry.label, 10.5, 0.62);
    if (at.x > MARGIN && at.x + own > rowWidth - MARGIN) at = { x: MARGIN, y: at.y + 32 };
    const item = { ...entry, ...at };
    at = { x: at.x + snap4(own + 28), y: at.y };
    width = Math.max(width, snap4(item.x + own + MARGIN));
    return item;
  });
  height = snap4(at.y + 34);
  return { width, height, layers, links, legend: { left: MARGIN, separatorY, items } };
};
