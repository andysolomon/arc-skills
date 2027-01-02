import { Effect } from "effect";
import { CuratedRenderUnsupportedError } from "../../errors.ts";
import type { ArcAnnotations } from "../../parser/annotations.ts";
import type { ActorRole } from "../../themes.ts";
import { VALUE } from "./layout.ts";
import { wrapMono } from "./measure.ts";
import {
  MAX_CARDS,
  MAX_FOCAL_VALUES,
  MAX_ROWS,
  type DocumentCard,
  type DocumentDirection,
  type DocumentModel,
  type DocumentRow,
  type OwnStyle,
  type ValueKind,
} from "./model.ts";
import { readStyle } from "./style.ts";

/** What Mermaid's `json` and `yaml` parsers make of a value. `ast` is its path, made unique where a key is used twice. */
type RawValue = { readonly path: string; readonly ast: string } & (
  | { readonly type: "object"; readonly members: ReadonlyArray<{ readonly key: string; readonly value: RawValue }> }
  | { readonly type: "array"; readonly items: ReadonlyArray<RawValue> }
  | { readonly type: "string"; readonly value: string; readonly multiline?: boolean }
  | { readonly type: "number"; readonly text: string }
  | { readonly type: "boolean"; readonly value: boolean }
  | { readonly type: "null" }
  /** `scalar` is the value it stands for when that isn't an object or a list. */
  | { readonly type: "alias"; readonly name: string; readonly target: string; readonly scalar?: RawValue }
);

interface RawDocument {
  readonly root?: RawValue;
  readonly title?: string;
  readonly direction?: DocumentDirection;
  readonly classDefs?: ReadonlyArray<{ readonly name: string; readonly styles: ReadonlyArray<string> }>;
  readonly styled?: ReadonlyArray<{ readonly ast: string; readonly classes: ReadonlyArray<string>; readonly styles: ReadonlyArray<string> }>;
  readonly folded?: ReadonlyArray<string>;
  readonly expanded?: ReadonlyArray<string>;
  readonly accTitle?: string;
  readonly accDescr?: string;
}

export interface NormalizeDocumentOptions {
  /** `JSON` or `YAML`, for the title and the messages. */
  readonly language: string;
  readonly title?: string | undefined;
  readonly eyebrow?: string | undefined;
  /** `--engine curated`: leave out the styles that can't be drawn instead of falling back to keep them. */
  readonly forced?: boolean | undefined;
  readonly config?: { readonly maxValueWidth?: number; readonly collapseDepth?: number } | undefined;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type DraftRow = Mutable<DocumentRow>;
type DraftCard = Omit<Mutable<DocumentCard>, "rows"> & { readonly rows: Array<DraftRow>; readonly parent: DraftCard | undefined };

const ROOT = "$";

/** Control characters, halves of a surrogate pair, and characters that can't be seen or turn the text around them, as JSON writes them. */
const visible = (text: string): string =>
  text.replace(/[\u0000-\u001f\u007f-\u009f\u200b\u2028-\u202e\u2060-\u2069\ufeff\ud800-\udfff]/gu, (c) => {
    const quoted = JSON.stringify(c).slice(1, -1);
    return quoted === c ? `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}` : quoted;
  });

/** A string that would read as something else, such as "42" or "true", or whose ends can't be seen. */
const AMBIGUOUS = /^$|^\s|\s$|^(?:true|false|null|~|\{\}|\[\])$|^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
/** What else YAML reads as a number, boolean or null. */
const AMBIGUOUS_YAML = /^(?:True|TRUE|False|FALSE|Null|NULL|[-+]?(?:0x[\da-fA-F]+|0o[0-7]+|0b[01]+|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|\.(?:inf|Inf|INF))|\.(?:nan|NaN|NAN))$/;
/** A key as it is, or in quotes when it is empty or its ends can't be seen. */
const keyOf = (key: string): string => (/^$|^\s|\s$/.test(key) ? `"${visible(key)}"` : visible(key));
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? "" : "s"}`;
const isFull = (v: RawValue): boolean => (v.type === "object" ? v.members.length > 0 : v.type === "array" && v.items.length > 0);
/** A list of nothing but objects and lists has no card of its own: its row leads to each of them. */
const isListOfCards = (v: RawValue): v is Extract<RawValue, { type: "array" }> => v.type === "array" && v.items.length > 0 && v.items.every(isFull);

const textOf = (v: RawValue, yaml: boolean): { readonly kind: ValueKind; readonly value: string; readonly block?: ReadonlyArray<string> } => {
  switch (v.type) {
    case "string": {
      // Mermaid marks `|` text only. `>` text is known by the line break that YAML ends it with.
      if (v.multiline === true || (yaml && /\S\n$/.test(v.value))) {
        const block = v.value.replace(/\n$/, "").split("\n").map(visible);
        return { kind: "string", value: block.join("\n"), block };
      }
      const text = visible(v.value);
      return { kind: "string", value: AMBIGUOUS.test(v.value) || (yaml && AMBIGUOUS_YAML.test(v.value)) ? `"${text}"` : text };
    }
    case "number":
      return { kind: "number", value: v.text };
    case "boolean":
      return { kind: "boolean", value: String(v.value) };
    case "null":
      return { kind: "null", value: "null" };
    case "object":
      return v.members.length === 0 ? { kind: "empty", value: "{}" } : { kind: "summary", value: `{${count(v.members.length, "key")}}` };
    case "array":
      return v.items.length === 0 ? { kind: "empty", value: "[]" } : { kind: "summary", value: `[${count(v.items.length, "item")}]` };
    case "alias":
      return v.scalar !== undefined ? textOf(v.scalar, yaml) : { kind: "alias", value: `*${visible(v.name)}` };
  }
};

/** Every value of the document, without recursion, as it may be nested deeply. */
const valuesOf = (root: RawValue): ReadonlyArray<RawValue> => {
  const all: Array<RawValue> = [];
  const left = [root];
  for (let v = left.pop(); v !== undefined; v = left.pop()) {
    all.push(v);
    const inside = v.type === "object" ? v.members.map((m) => m.value) : v.type === "array" ? v.items : [];
    for (let i = inside.length - 1; i >= 0; i -= 1) left.push(inside[i]!);
  }
  return all;
};

/** Mermaid takes `$.a` and `$["a b"]` for `a` and `["a b"]` when the document is an object. */
const pathKey = (path: string): string => path.replace(/^\$\.(?=.)/, "").replace(/^\$(?=\[")/, "");

/**
 * Turns Mermaid's model of a `json` or `yaml` diagram into cards: one for each object and list that
 * isn't empty, with a row for each of its values.
 */
export const normalizeDocument = (
  rawModel: unknown,
  annotations: ArcAnnotations,
  options: NormalizeDocumentOptions,
): Effect.Effect<DocumentModel, CuratedRenderUnsupportedError> =>
  Effect.gen(function* () {
    const unsupported = (reason: string) => Effect.fail(new CuratedRenderUnsupportedError({ diagramType: options.language.toLowerCase(), reason }));
    const raw = (rawModel ?? {}) as RawDocument;
    const { root } = raw;
    if (root === undefined) return yield* unsupported("the document is empty");
    const warnings: Array<string> = [];
    const values = valuesOf(root);

    // ---- the source's own styles
    const classes = new Map((raw.classDefs ?? []).map((c) => [c.name, c.styles]));
    const styled = new Map((raw.styled ?? []).map((s) => [s.ast, s]));
    const unread = new Set<string>();
    const unknownClasses = new Set<string>();
    const styleOf = (id: string, card: boolean): OwnStyle | undefined => {
      const own = styled.get(id);
      const names = [...(card && classes.has("default") ? ["default"] : []), ...(own?.classes ?? [])];
      for (const name of names) if (!classes.has(name)) unknownClasses.add(name);
      const read = readStyle([...names.flatMap((name) => classes.get(name) ?? []), ...(own?.styles ?? [])]);
      for (const declaration of read.unread) unread.add(declaration);
      return Object.keys(read.style).length > 0 ? read.style : undefined;
    };

    // ---- anchors, by the value they name
    const anchors = new Map<string, Set<string>>();
    for (const v of values) {
      if (v.type === "alias") anchors.set(v.target, (anchors.get(v.target) ?? new Set()).add(`&${visible(v.name)}`));
    }
    const notesOf = (v: RawValue): ReadonlyArray<string> => {
      const tag = Object.entries(annotations.nodes).find(([path]) => pathKey(path) === v.path)?.[1].tag;
      return [...(anchors.get(v.ast) ?? []), ...(tag !== undefined ? [tag] : [])];
    };

    // ---- cards
    const folded = new Set(raw.folded ?? []);
    const expanded = new Set(raw.expanded ?? []);
    const depthLimit = options.config?.collapseDepth ?? Infinity;
    const wrapAt = Math.max(60, options.config?.maxValueWidth ?? 300);
    const cards: Array<DraftCard> = [];
    const rowOf = new Map<string, { readonly row: DraftRow; readonly card: DraftCard }>();
    let rows = 0;
    const tooLarge = (): boolean => cards.length > MAX_CARDS || rows > MAX_ROWS;

    const addCard = (v: RawValue, name: string, header: string | undefined, parent: DraftCard | undefined, open: boolean, stub: boolean): void => {
      if (tooLarge()) return;
      const notes = notesOf(v).join(" ");
      const depth = parent === undefined ? 0 : parent.depth + 1;
      const shown = header ?? (notes !== "" ? name : undefined);
      const card: DraftCard = {
        id: v.ast,
        depth,
        header: stub ? `${shown} …` : shown,
        ...(notes !== "" ? { tag: notes } : {}),
        role: "backend",
        onFocalPath: false,
        rows: [],
        parent,
        style: styleOf(v.ast, true),
      };
      cards.push(card);
      if (stub) return;
      const entries: ReadonlyArray<readonly [key: string | undefined, value: RawValue]> =
        !isFull(v) ? [[undefined, v]] : v.type === "object" ? v.members.map((m) => [keyOf(m.key), m.value]) : v.type === "array" ? v.items.map((item, i) => [String(i), item]) : [];
      const inside: Array<() => void> = [];
      for (const [key, value] of entries) {
        rows += 1;
        const drop = depth + 1 > depthLimit && !open && !expanded.has(value.ast);
        const listed = isListOfCards(value);
        const parts = value === v || !isFull(value) ? [] : listed ? value.items : [value];
        const itemName = v.type === "array" ? `${name}[${key}]` : (key ?? name);
        const drawn = folded.has(value.ast) ? [] : parts.filter((p) => !drop || expanded.has(p.ast));
        drawn.forEach((p) => {
          const label = listed ? `${itemName}[${value.items.indexOf(p)}]` : itemName;
          inside.push(() => addCard(p, label, label, card, open || expanded.has(value.ast) || expanded.has(p.ast), listed && folded.has(p.ast)));
        });
        const text = textOf(value, options.language === "YAML");
        const note = [
          ...(value.type === "alias" && value.scalar !== undefined ? [`*${visible(value.name)}`] : []),
          // A card says its own
          ...(drawn.some((p) => p === value) || value === v ? [] : notesOf(value)),
        ].join(" ");
        const shownValue = parts.length > 0 && drawn.length === 0 ? `${text.value} …` : text.value;
        const plain = value.type === "alias" ? value.scalar : value;
        const style = drawn.some((p) => p === value) || value === v ? undefined : styleOf(value.ast, false);
        const row: DraftRow = {
          id: value.ast,
          key,
          kind: text.kind,
          value: shownValue,
          lines: (text.block ?? [shownValue]).flatMap((line) => wrapMono(line, wrapAt, VALUE.size)),
          ...(note !== "" ? { note } : {}),
          ...(plain?.type === "string" && HEX_COLOR.test(plain.value) ? { swatch: plain.value.toLowerCase() } : {}),
          children: drawn.map((p) => p.ast),
          focal: false,
          ...(style !== undefined ? { style } : {}),
        };
        card.rows.push(row);
        rowOf.set(value.ast, { row, card });
        if (tooLarge()) return;
      }
      for (const add of inside) add();
    };
    const given = options.title ?? annotations.title ?? (raw.title?.trim() || undefined);
    addCard(root, ROOT, given, undefined, expanded.has(root.ast), false);

    if (tooLarge()) {
      return yield* unsupported(
        `the document has over ${cards.length > MAX_CARDS ? `${MAX_CARDS} objects and lists` : `${MAX_ROWS} values`}; fold a part of it with <path>@{ view: collapsed }`,
      );
    }
    if (unread.size > 0) {
      const what = [...unread].join(", ");
      if (options.forced !== true) {
        return yield* unsupported(`the source sets styles that only Mermaid draws (${what}); pass --engine curated to draw it curated without them`);
      }
      warnings.push(`dropped the source's own styles: ${what}`);
    }
    for (const name of unknownClasses) warnings.push(`no classDef names the class "${name}"`);

    // ---- %% @arc hints
    const byPath = new Map<string, string>();
    for (const v of values) if (!byPath.has(v.path)) byPath.set(v.path, v.ast);
    const cardOf = new Map(cards.map((c) => [c.id, c]));
    const idOf = (path: string): string | undefined => byPath.get(pathKey(path));
    const hints = Object.entries(annotations.nodes);
    const wanted = new Set([...hints.filter(([, hint]) => hint.role === "focal").map(([path]) => path), ...annotations.focalNodes]);
    for (const path of new Set([...hints.map(([p]) => p), ...wanted])) {
      const id = idOf(path);
      if (id === undefined) warnings.push(`no value has the path ${path}`);
      else if (!cardOf.has(id) && !rowOf.has(id)) warnings.push(`${path} is in a folded part, so its hints are not drawn`);
    }
    for (const [path, hint] of hints) {
      const card = cardOf.get(idOf(path) ?? "");
      if (hint.sublabel !== undefined) warnings.push(`a value has no sublabel; use tag= for ${path}`);
      if (hint.role === undefined || hint.role === "focal") continue;
      if (card !== undefined) card.role = hint.role satisfies ActorRole;
      else if (rowOf.has(idOf(path) ?? "")) warnings.push(`${path} has no card of its own, so only the role focal shows on it`);
    }
    const focal = [...new Set([...wanted].flatMap((path) => idOf(path) ?? []))].filter((id) => cardOf.has(id) || rowOf.has(id));
    for (const id of focal.slice(MAX_FOCAL_VALUES)) warnings.push(`only ${MAX_FOCAL_VALUES} focal values are drawn; ignored ${id}`);
    for (const id of focal.slice(0, MAX_FOCAL_VALUES)) {
      const card = cardOf.get(id);
      const at = rowOf.get(id);
      if (card !== undefined) card.role = "focal";
      else at!.row.focal = true;
      for (let c = card ?? at?.card; c !== undefined; c = c.parent) c.onFocalPath = true;
    }

    const accTitle = raw.accTitle?.trim() || undefined;
    return {
      title: given ?? accTitle ?? `${options.language} document`,
      eyebrow: options.eyebrow ?? annotations.eyebrow ?? `${options.language} · Arc Diagram`,
      description: raw.accDescr?.trim() || describe(options.language, cards),
      direction: raw.direction ?? "LR",
      cards: cards.map(({ parent: _, ...card }) => card),
      warnings,
    };
  });

const describe = (language: string, cards: ReadonlyArray<DraftCard>): string => {
  const keys = cards[0]!.rows.flatMap((r) => r.key ?? []);
  const named = keys.length > 0 ? `: ${keys.slice(0, 12).join(", ")}${keys.length > 12 ? " and more" : ""}` : "";
  return `${language} document with ${count(cards[0]!.rows.length, "top-level value")}${named}.`;
};
