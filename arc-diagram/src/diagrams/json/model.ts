import type { ActorRole } from "../../themes.ts";

/** Larger documents are left to Mermaid. Folding a part, `items@{ view: collapsed }`, leaves it out of the count. */
export const MAX_CARDS = 60;
export const MAX_ROWS = 300;
export const MAX_FOCAL_VALUES = 2;

export type DocumentDirection = "LR" | "RL" | "TB" | "BT";

/** `summary` is an object or a list drawn in cards of its own, `empty` one with nothing in it. */
export type ValueKind = "string" | "number" | "boolean" | "null" | "summary" | "empty" | "alias";

/** The source's own look for a value, from `style`, `class` and `classDef`. Colors are ones `parseColor` reads. */
export interface OwnStyle {
  readonly fill?: string | undefined;
  readonly stroke?: string | undefined;
  readonly color?: string | undefined;
  readonly strokeWidth?: number | undefined;
  readonly dash?: string | undefined;
}

export interface DocumentRow {
  /** Mermaid's path to the value, made unique where a key is used twice. */
  readonly id: string;
  /** The key, or the place in a list. Not there when the document is a single value. */
  readonly key?: string | undefined;
  readonly kind: ValueKind;
  readonly value: string;
  /** The value as drawn: a YAML block keeps its line breaks, and long text is wrapped. */
  readonly lines: ReadonlyArray<string>;
  /** An anchor (`&base`), an alias (`*base`) or a tag, at the right of the row. */
  readonly note?: string | undefined;
  /** The color a string such as `#ff8800` names. */
  readonly swatch?: string | undefined;
  /** Ids of the cards that hold what is in this value. */
  readonly children: ReadonlyArray<string>;
  readonly focal: boolean;
  readonly style?: OwnStyle | undefined;
}

export interface DocumentCard {
  readonly id: string;
  /** 0 for the document itself. */
  readonly depth: number;
  readonly header?: string | undefined;
  readonly tag?: string | undefined;
  readonly role: ActorRole;
  /** On the way from the top of the document to a focal value, so its line is accented. */
  readonly onFocalPath: boolean;
  readonly rows: ReadonlyArray<DocumentRow>;
  readonly style?: OwnStyle | undefined;
}

export interface DocumentModel {
  readonly title: string;
  readonly eyebrow: string;
  readonly description: string;
  readonly direction: DocumentDirection;
  /** A card comes before the cards it leads to, and those are in the order of their rows. */
  readonly cards: ReadonlyArray<DocumentCard>;
  readonly warnings: ReadonlyArray<string>;
}
