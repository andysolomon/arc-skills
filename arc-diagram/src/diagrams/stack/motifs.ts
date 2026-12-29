import { Schema } from "effect";

/**
 * The picture on a plate that says what kind of layer it is: rows for a schema, a drum for data
 * access, arrows that arrive at a bar for entry points. Each is a few flat pieces, written from the
 * far corner to the near one, which is the order to draw them in.
 *
 * Places are `u` and `v` from 0 at the plate's far corner to 100 at the near one, as on the plate:
 * `u` runs to the right corner and `v` to the left. Heights are in pixels.
 */
export const MOTIF_NAMES = ["prep", "schema", "data", "logic", "entry", "ui", "cleanup", "selectors", "domain"] as const;
export const MotifNameSchema = Schema.Literals(MOTIF_NAMES);
export type MotifName = typeof MotifNameSchema.Type;

type At = readonly [u: number, v: number];

interface Raised {
  /** How far its foot is above the plate. */
  readonly z?: number;
  readonly height: number;
  /** The one piece of a picture to look at first. */
  readonly strong?: boolean;
}

export type Piece =
  /** A flat block, from one corner to the other. Its corners are rounded by a share of its shorter side. */
  | (Raised & { readonly is: "slab"; readonly from: At; readonly to: At; readonly corner?: number })
  /** A round one. Its radius is in the same units as its place. */
  | (Raised & { readonly is: "drum"; readonly at: At; readonly radius: number })
  /** A line drawn on the plate, or on a piece `z` above it. */
  | { readonly is: "line"; readonly through: ReadonlyArray<At>; readonly z?: number; readonly closed?: boolean; readonly filled?: boolean; readonly dashed?: boolean; readonly strong?: boolean };

const slab = (from: At, to: At, height: number, more: Partial<Raised> & { readonly corner?: number } = {}): Piece => ({ is: "slab", from, to, height, ...more });
const drum = (at: At, radius: number, height: number, more: Partial<Raised> = {}): Piece => ({ is: "drum", at, radius, height, ...more });
const line = (through: ReadonlyArray<At>, more: Omit<Extract<Piece, { is: "line" }>, "is" | "through"> = {}): Piece => ({ is: "line", through, ...more });
/** Where something was, or is to go. */
const ghost = ([u0, v0]: At, [u1, v1]: At): Piece => line([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], { closed: true, dashed: true });
const cross = ([u, v]: At, r: number): ReadonlyArray<Piece> => [line([[u - r, v], [u + r, v]]), line([[u, v - r], [u, v + r]])];
/** A drum in rings, as a database is drawn. */
const rings = (at: At, radius: number, count: number, height: number, more: Partial<Raised> = {}): ReadonlyArray<Piece> =>
  Array.from({ length: count }, (_, i) => drum(at, radius, height, { ...more, z: (more.z ?? 0) + i * (height + 2) }));

const MOTIFS: Readonly<Record<MotifName, ReadonlyArray<Piece>>> = {
  /** Moved, not changed: where a block was, and the block where it is now. */
  prep: [ghost([22, 52], [44, 74]), line([[47, 59], [57, 49]]), line([[51, 49], [57, 49], [57, 55]]), slab([58, 26], [80, 48], 10, { strong: true })],
  /** A table: a header and its rows. */
  schema: [
    slab([24, 22], [76, 33], 6, { strong: true }),
    ...[37, 52, 67].map((v) => slab([24, v], [76, v + 11], 6)),
    ...[37, 52, 67].flatMap((v) => [line([[41, v + 1.5], [41, v + 9.5]], { z: 6 }), line([[58, v + 1.5], [58, v + 9.5]], { z: 6 })]),
  ],
  /** A database. */
  data: rings([50, 50], 20, 3, 7),
  /** Rules: one thing leads to another, or to a third. */
  logic: [
    line([[32, 32], [66, 38]]),
    line([[32, 32], [38, 66]]),
    line([[66, 38], [72, 72]]),
    line([[38, 66], [72, 72]], { dashed: true }),
    drum([32, 32], 9, 8, { strong: true }),
    drum([66, 38], 7, 6),
    drum([38, 66], 7, 6),
    drum([72, 72], 7, 6),
  ],
  /** The ways in: three calls that arrive at one front. */
  entry: [
    slab([24, 26], [76, 40], 10, { strong: true }),
    ...[34, 50, 66].flatMap((u) => [line([[u, 82], [u, 50]]), line([[u - 4, 54], [u, 50], [u + 4, 54]])]),
  ],
  /** A window: its bar, a side panel and two cards. */
  ui: [
    slab([20, 20], [80, 80], 5, { corner: 0.06 }),
    line([[20, 31], [80, 31]], { z: 5 }),
    ...[26, 31, 36].map((u): Piece => line([[u, 25.5], [u + 1.5, 25.5]], { z: 5 })),
    slab([26, 37], [40, 74], 3, { z: 5 }),
    slab([46, 37], [74, 53], 3, { z: 5, strong: true }),
    slab([46, 58], [74, 74], 3, { z: 5 }),
  ],
  /** Taken out: three that are gone and the one that stays. */
  cleanup: [
    ghost([24, 24], [46, 46]),
    ...cross([35, 35], 5),
    ghost([54, 24], [76, 46]),
    ...cross([65, 35], 5),
    ghost([24, 54], [46, 76]),
    ...cross([35, 65], 5),
    slab([54, 54], [76, 76], 10),
  ],
  /** A query: a database, and the rows it gives back. */
  selectors: [
    line([[42, 42], [68, 68]]),
    ...rings([40, 40], 13, 2, 7),
    ...[60, 70, 80].map((v) => slab([54, v - 3], [84, v + 3], 4, { strong: v === 60 })),
  ],
  /** A record and its trigger. */
  domain: [
    slab([26, 26], [74, 74], 12),
    line([[56, 32], [38, 54], [49, 54], [44, 70], [63, 46], [52, 46]], { z: 12, closed: true, filled: true, strong: true }),
  ],
};

/** Other names for the same pictures, as the layers of a Salesforce stack are called. */
const ALSO: ReadonlyMap<string, MotifName> = new Map([["metadata", "schema"], ["config", "schema"], ["services", "logic"], ["rules", "logic"], ["data-access", "data"], ["api", "entry"]]);

/** Every name a source may give a layer's kind. */
export const motifNames: ReadonlyArray<string> = [...MOTIF_NAMES, ...ALSO.keys()];

const isMotifName = Schema.is(MotifNameSchema);

export const motifOf = (kind: string | undefined): MotifName | undefined => {
  const name = kind?.trim().toLowerCase();
  return isMotifName(name) ? name : ALSO.get(name ?? "");
};

/** The kind that says a layer is meant to have no picture. */
export const NO_MOTIF = "none";

/** Words in a layer's name that say what kind it is, as the layers of a stack of pull requests are named. */
const SAYS: ReadonlyArray<readonly [MotifName, RegExp]> = [
  ["prep", /\b(prep|preparation|refactors?|refactoring)\b/i],
  ["schema", /\b(schemas?|metadata|config|configuration|migrations?)\b/i],
  ["data", /^data$|\b(data[ -](access|layer)|repository|repositories|queries)\b/i],
  ["logic", /\b(logic|rules|services?)\b/i],
  ["entry", /\b(entry points?|apis?|routes?|controllers?|endpoints?|handlers?)\b/i],
  ["ui", /\b(ui|lwc|components|pages)\b/i],
  ["cleanup", /\b(clean[ -]?up)\b/i],
  ["selectors", /\bselectors?\b/i],
  ["domain", /\bdomain\b/i],
];

/** The kind a layer's name says it is, or none when it says nothing, or more than one. */
export const motifSaidBy = (label: string): MotifName | undefined => {
  const said = SAYS.filter(([, words]) => words.test(label));
  return said.length === 1 ? said[0]![0] : undefined;
};

export const piecesOf = (motif: MotifName): ReadonlyArray<Piece> => MOTIFS[motif];
