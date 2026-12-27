/** The `%% @arc` comments: what Mermaid has no words for. Mermaid itself skips them, so the source still draws anywhere. */
import { Effect } from "effect";
import { ChartSourceError } from "./spec.ts";
import { clean } from "./text.ts";

const NUMBERS = ["focal", "unit", "prefix", "decimals"] as const;
export const HINTS = { xychart: [...NUMBERS, "note", "switch", "sort", "gap"], pie: [...NUMBERS, "units", "per-row", "tone"], radar: NUMBERS, quadrantChart: ["focal"] } as const;
export type ChartType = keyof typeof HINTS;

export interface Hints {
  /** The last value given for each hint. */
  readonly get: (name: (typeof HINTS)[ChartType][number]) => string | undefined;
  readonly notes: ReadonlyMap<string, string>;
  readonly gaps: ReadonlyArray<string>;
}

const COMMENT = /^[^\S\n]*%%[^\S\n]*@arc\b[^\S\n]*(.*?)[^\S\n]*$/gm;
const HINT = /^([a-z-]+)(?:\s+(?:"([^"]*)"|([^:"]+?)))?\s*(?::\s*(.*))?$/;
const quoted = /^"([^"]*)"$/;
const bare = (text: string) => quoted.exec(text)?.[1] ?? text;

/** `ms` stands a space away from its number, and `%` does not. Quotes keep a unit exactly as it is. */
const spaced = (unit: string) => quoted.exec(unit)?.[1] ?? unit.split("|").map((word) => (/^[\p{L}\p{N}]/u.test(word.trim()) ? ` ${word.trim()}` : word.trim())).join("|");

export const readHints = Effect.fn("readHints")(function* (source: string, type: ChartType) {
  const values = new Map<string, string>();
  const notes = new Map<string, string>();
  for (const [, text = ""] of source.matchAll(COMMENT)) {
    const [, name = "", inQuotes, plain, value = ""] = HINT.exec(text) ?? [];
    const about = inQuotes ?? plain;
    const known: ReadonlyArray<string> = HINTS[type];
    if (!known.includes(name)) return yield* new ChartSourceError({ message: `"%% @arc ${text}" is not a hint for ${type}. It takes ${known.join(", ")}.` });
    if ((name === "note") !== (about !== undefined) || (name === "units" ? value !== "" : value === "")) {
      const form = name === "note" ? 'note "a name": its words' : name === "units" ? "units" : `${name}: ...`;
      return yield* new ChartSourceError({ message: `"%% @arc ${text}" is written %% @arc ${form}` });
    }
    if (about !== undefined) notes.set(clean(about), clean(bare(value)));
    else values.set(name, name === "unit" ? spaced(value) : name === "gap" ? value : name === "prefix" ? bare(value) : clean(bare(value)));
  }
  const gaps = [...(values.get("gap") ?? "").matchAll(/\s*"([^"]*)"\s*|[^,]+/g)].map(([text, inside]) => clean(inside ?? text)).filter((name) => name !== "");
  return { get: (name) => values.get(name), notes, gaps } satisfies Hints;
});
