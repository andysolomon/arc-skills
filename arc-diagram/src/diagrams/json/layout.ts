import type { Point, Rect } from "../flowchart/layout.ts";
import { around } from "../shared/parts.ts";
import { renameLegend, type LegendNames } from "../shared/legend.ts";
import { estimateTextWidth, snap4 } from "../shared/text.ts";
import { measureTreeText } from "../treeview/layout.ts";
import { monoWidth } from "./measure.ts";
import type { DocumentCard, DocumentModel, DocumentRow } from "./model.ts";

/** Cards are sized and spaced as an entity's are. */
export const CARD = { pad: 12, radius: 8, header: 32, row: 20, line: 15, rowsPad: 6, minWidth: 112 } as const;
export const HEADER = { size: 12.5 } as const;
export const VALUE = { size: 10.5 } as const;
export const TAG = { size: 10.5 } as const;
export const SWATCH = { size: 10, gap: 6 } as const;
const KEY_GAP = 16;
const NOTE_GAP = 16;

const MARGIN = 48;
/** Between two cards side by side across the way the document grows. */
const SIBLING_GAP = { LR: 24, TB: 32 } as const;
/** Lines run straight out of a card, and into one, for this long. */
const STUB = 24;
/** Between two lines that run side by side. */
const LANE = 12;
/** A turn smaller than this is taken out by moving the parent card. */
const SMALL_TURN = 14;

export interface PositionedRow {
  readonly row: DocumentRow;
  /** Top of the row. */
  readonly y: number;
  readonly height: number;
  /** Middle of its first line, where a line leaves. */
  readonly cy: number;
}

export interface PositionedCard extends Rect {
  readonly card: DocumentCard;
  /** 0 for a card without a header. */
  readonly headerHeight: number;
  readonly valueX: number;
  readonly rows: ReadonlyArray<PositionedRow>;
}

/** The line from a row to a card that holds what is in its value. */
export interface PositionedLink {
  readonly index: number;
  readonly from: string;
  /** The row's place in its card. */
  readonly row: number;
  readonly to: string;
  readonly points: ReadonlyArray<Point>;
  readonly focal: boolean;
}

export interface DocumentLegend {
  readonly separatorY: number;
  readonly eyebrowY: number;
  readonly items: ReadonlyArray<{ readonly label: string; readonly x: number; readonly y: number; readonly width: number }>;
}

export interface DocumentLayout {
  readonly width: number;
  readonly height: number;
  readonly cards: ReadonlyArray<PositionedCard>;
  readonly links: ReadonlyArray<PositionedLink>;
  readonly legend?: DocumentLegend | undefined;
}

export interface DocumentLayoutOptions {
  readonly showLegend?: boolean | undefined;
  readonly legendNames?: LegendNames | undefined;
  readonly warnings?: Array<string> | undefined;
}

/** A header is a key, so it may hold emoji, as a file name may. */
export const headerWidth = (text: string): number => measureTreeText(text, HEADER.size, true);

/** A card at 0,0. */
const measured = (card: DocumentCard): PositionedCard => {
  const headerHeight = card.header !== undefined ? CARD.header : 0;
  const keys = card.rows.map((r) => (r.key !== undefined ? monoWidth(r.key, VALUE.size) : 0));
  const keyColumn = card.rows.some((r) => r.key !== undefined) ? Math.max(...keys) + KEY_GAP : 0;
  const values = card.rows.map(
    (r) =>
      (r.swatch !== undefined ? SWATCH.size + SWATCH.gap : 0) +
      Math.max(...r.lines.map((l) => monoWidth(l, VALUE.size))) +
      (r.note !== undefined ? NOTE_GAP + monoWidth(r.note, VALUE.size) : 0),
  );
  const header = (card.header !== undefined ? headerWidth(card.header) : 0) + (card.tag !== undefined ? NOTE_GAP + monoWidth(card.tag, TAG.size) : 0);
  let y = headerHeight + (card.rows.length > 0 ? CARD.rowsPad : 0);
  const rows = card.rows.map((row) => {
    const height = CARD.row + (row.lines.length - 1) * CARD.line;
    const placed = { row, y, height, cy: y + CARD.row / 2 };
    y += height;
    return placed;
  });
  return {
    card,
    x: 0,
    y: 0,
    width: snap4(Math.max(CARD.minWidth, 2 * CARD.pad + Math.max(header, keyColumn + Math.max(0, ...values)))),
    height: y + (rows.length > 0 ? CARD.rowsPad : 0),
    headerHeight,
    valueX: CARD.pad + keyColumn,
    rows,
  };
};

/**
 * The layout works in two axes: `main`, the way the document grows, and `cross`. For `LR`, main is x
 * and cross is y. `RL` and `BT` are turned around at the very end.
 */
interface Exit {
  readonly row: number;
  /** Where the lines of the row run to the next cards: the row itself, or a lane beside the card when cards are under it. */
  readonly cross: number;
  /** The side of the card the row's line leaves, when that isn't the one facing the next cards. */
  readonly side?: number | undefined;
  readonly children: ReadonlyArray<string>;
}

interface Shape {
  readonly size: PositionedCard;
  readonly main: number;
  /** What the card and the lanes beside it take up, from the card's own 0. */
  readonly lo: number;
  readonly hi: number;
  /** Where a line arrives. */
  readonly entry: number;
  /** In cross order, so that no two lines of a card have to cross. */
  readonly exits: ReadonlyArray<Exit>;
}

const shapeOf = (size: PositionedCard, direction: DocumentModel["direction"]): Shape => {
  const leading = size.rows.flatMap((r, row) => (r.row.children.length > 0 ? [{ row, cy: r.cy, children: r.row.children }] : []));
  if (direction === "LR" || direction === "RL") {
    return {
      size,
      main: size.width,
      lo: 0,
      hi: size.height,
      entry: size.headerHeight > 0 ? size.headerHeight / 2 : size.height / 2,
      exits: leading.map(({ row, cy, children }) => ({ row, cross: cy, children })),
    };
  }
  // Rows leave at the sides. The row farthest from the next cards takes the outermost lane, so no
  // other row's line has to pass through it.
  const n = leading.length;
  const split = n === 1 ? 0 : direction === "TB" ? Math.ceil(n / 2) : Math.floor(n / 2);
  const left = leading.slice(0, split);
  const right = leading.slice(split);
  if (direction === "TB") right.reverse();
  else left.reverse();
  return {
    size,
    main: size.height,
    lo: -left.length * LANE,
    hi: size.width + right.length * LANE,
    entry: size.width / 2,
    exits: [
      ...left.map(({ row, children }, i) => ({ row, cross: -(left.length - i) * LANE, side: 0, children })),
      ...right.map(({ row, children }, i) => ({ row, cross: size.width + (i + 1) * LANE, side: size.width, children })),
    ],
  };
};

/** Each card's place across, its children packed as close as the cards under them allow and the card in their middle. */
const placeAcross = (shapes: ReadonlyMap<string, Shape>, root: string, gap: number): ReadonlyMap<string, number> => {
  const offset = new Map<string, number>();
  type Extent = { readonly lo: number; readonly hi: number };
  /** How far the cards at each depth reach, from the card's own 0. */
  const place = (id: string): ReadonlyArray<Extent> => {
    const shape = shapes.get(id)!;
    const under: Array<Extent> = [];
    const turns: Array<number> = [];
    for (const exit of shape.exits) {
      for (const child of exit.children) {
        const reach = place(child);
        const at = Math.max(...reach.map((r, d) => (under[d] !== undefined ? under[d].hi + gap - r.lo : -Infinity)));
        const shift = at === -Infinity ? 0 : at;
        offset.set(child, shift);
        reach.forEach((r, d) => {
          under[d] = { lo: Math.min(under[d]?.lo ?? Infinity, r.lo + shift), hi: Math.max(under[d]?.hi ?? -Infinity, r.hi + shift) };
        });
        turns.push(shift + shapes.get(child)!.entry - exit.cross);
      }
    }
    if (turns.length === 0) return [{ lo: shape.lo, hi: shape.hi }];
    const middle = Math.round((Math.min(...turns) + Math.max(...turns)) / 2);
    const nearest = turns.reduce((a, b) => (Math.abs(b - middle) < Math.abs(a - middle) ? b : a));
    const own = Math.abs(nearest - middle) < SMALL_TURN ? nearest : middle;
    for (const exit of shape.exits) for (const child of exit.children) offset.set(child, offset.get(child)! - own);
    return [{ lo: shape.lo, hi: shape.hi }, ...under.map((u) => ({ lo: u.lo - own, hi: u.hi - own }))];
  };
  const lowest = Math.min(...place(root).map((r) => r.lo));
  const cross = new Map([[root, -lowest]]);
  // A card comes before its children
  for (const [id, shape] of shapes) for (const exit of shape.exits) for (const child of exit.children) cross.set(child, cross.get(id)! + offset.get(child)!);
  return cross;
};

interface Trunk {
  readonly from: string;
  readonly exit: Exit;
  readonly at: number;
  readonly lo: number;
  readonly hi: number;
}

/**
 * Which lane each row's line turns in, 0 being nearest the cards it comes from, and -1 for a line
 * with no turn. Lines leave and arrive in the same order, so a line that turns past where another
 * leaves only has to turn beyond it, and then the two never meet.
 */
const lanesOf = (trunks: ReadonlyArray<Trunk>): ReadonlyArray<number> => {
  const near = LANE - 2;
  const lanes = new Map<number, number>();
  const laneOf = (i: number): number => {
    const known = lanes.get(i);
    if (known !== undefined) return known;
    const t = trunks[i]!;
    const inside = trunks.flatMap((o, j) => (j !== i && o.at > t.lo - near && o.at < t.hi + near ? [laneOf(j)] : []));
    const lane = t.hi - t.lo < 0.5 ? -1 : Math.max(-1, ...inside) + 1;
    lanes.set(i, lane);
    return lane;
  };
  return trunks.map((_, i) => laneOf(i));
};

/** Places a document's cards and draws the lines between them. No card, line or text leaves the canvas. */
export const layoutDocument = (model: DocumentModel, options: DocumentLayoutOptions = {}): DocumentLayout => {
  const { direction } = model;
  const sideways = direction === "LR" || direction === "RL";
  const shapes = new Map(model.cards.map((c) => [c.id, shapeOf(measured(c), direction)]));
  const cross = placeAcross(shapes, model.cards[0]!.id, SIBLING_GAP[sideways ? "LR" : "TB"]);

  const levels: Array<Array<string>> = [];
  for (const c of model.cards) (levels[c.depth] ??= []).push(c.id);
  const start: Array<number> = [];
  const routes: Array<{ readonly from: string; readonly row: number; readonly to: string; readonly points: ReadonlyArray<readonly [main: number, cross: number]> }> = [];
  let main = 0;
  levels.forEach((ids, depth) => {
    start[depth] = main;
    const end = main + Math.max(...ids.map((id) => shapes.get(id)!.main));
    const trunks: ReadonlyArray<Trunk> = ids
      .flatMap((from) =>
        shapes.get(from)!.exits.map((exit) => {
          const at = cross.get(from)! + exit.cross;
          const stops = [at, ...exit.children.map((c) => cross.get(c)! + shapes.get(c)!.entry)];
          return { from, exit, at, lo: Math.min(...stops), hi: Math.max(...stops) };
        }),
      )
      .sort((a, b) => a.at - b.at);
    const lanes = lanesOf(trunks);
    const next = end + 2 * STUB + Math.max(0, ...lanes) * LANE;
    trunks.forEach(({ from, exit, at }, i) => {
      const { size } = shapes.get(from)!;
      const turn = end + STUB + Math.max(0, lanes[i]!) * LANE;
      const { cy } = size.rows[exit.row]!;
      const out: ReadonlyArray<readonly [number, number]> =
        exit.side === undefined
          ? [[main + size.width, at]]
          : [
              [main + (direction === "BT" ? size.height - cy : cy), cross.get(from)! + exit.side],
              [main + (direction === "BT" ? size.height - cy : cy), at],
            ];
      for (const to of exit.children) {
        const arrive = cross.get(to)! + shapes.get(to)!.entry;
        routes.push({
          from,
          row: exit.row,
          to,
          points: [...out, ...(Math.abs(arrive - at) < 0.5 ? [] : ([[turn, at], [turn, arrive]] as const)), [next, arrive]],
        });
      }
    });
    main = depth === levels.length - 1 ? end : next;
  });
  const reach = Math.max(...[...shapes].map(([id, s]) => cross.get(id)! + s.hi));

  const flipped = direction === "RL" || direction === "BT";
  const point = (m: number, c: number): Point => {
    const along = MARGIN + (flipped ? main - m : m);
    return sideways ? { x: along, y: MARGIN + c } : { x: MARGIN + c, y: along };
  };
  const cards = model.cards.map((card): PositionedCard => {
    const shape = shapes.get(card.id)!;
    const near = start[card.depth]!;
    const { x, y } = point(flipped ? near + shape.main : near, cross.get(card.id)!);
    const { size } = shape;
    return { ...size, x, y, valueX: x + size.valueX, rows: size.rows.map((r) => ({ ...r, y: y + r.y, cy: y + r.cy })) };
  });
  const order = new Map(model.cards.map((c, i) => [c.id, i]));
  const onPath = new Set(model.cards.filter((c) => c.onFocalPath).map((c) => c.id));
  const links = routes
    .sort((a, b) => order.get(a.to)! - order.get(b.to)!)
    .map((r, index): PositionedLink => ({ ...r, index, points: r.points.map(([m, c]) => point(m, c)), focal: onPath.has(r.to) }));

  let width = snap4((sideways ? main : reach) + 2 * MARGIN);
  let height = snap4((sideways ? reach : main) + 2 * MARGIN);

  const focal = links.some((l) => l.focal) || cards.some((c) => c.card.role === "focal" || c.rows.some((r) => r.row.focal));
  const entries = renameLegend(focal ? [{ label: "Focal path" }] : [], options);
  if (options.showLegend === false || entries.length === 0) return { width, height, cards, links };
  const separatorY = height - MARGIN + 28;
  const items = entries.map(({ label }) => ({ label, x: MARGIN, y: separatorY + 40, width: 44 + estimateTextWidth(label, 10.5) }));
  width = Math.max(width, snap4(Math.max(...items.map((i) => i.x + i.width)) + MARGIN));
  height = snap4(separatorY + 64);
  return { width, height, cards, links, legend: { separatorY, eyebrowY: separatorY + 18, items } };
};

export const linkBox = (link: PositionedLink): Rect => around(link.points);
