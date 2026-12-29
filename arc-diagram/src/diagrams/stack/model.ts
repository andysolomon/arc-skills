import { safeLink } from "../shared/link.ts";
import type { ArcAnnotations } from "../../parser/annotations.ts";
import type { ActorRole } from "../../themes.ts";
import type { FlowchartModel } from "../flowchart/model.ts";
import { motifNames, motifOf, motifSaidBy, NO_MOTIF, type MotifName } from "./motifs.ts";

/** A thing in a layer, such as a file: a node of the layer's subgraph. */
export interface StackPart {
  readonly id: string;
  readonly label: string;
  readonly focal: boolean;
}

/** A plate: a node of the flowchart, or a subgraph with its nodes as parts. */
export interface StackLayer {
  readonly id: string;
  readonly label: string;
  readonly sublabel?: string | undefined;
  readonly tag?: string | undefined;
  readonly role: ActorRole;
  readonly link?: string | undefined;
  readonly tooltip?: string | undefined;
  /** What makes the plate thicker, as written, and the number read from it. */
  readonly size?: { readonly text: string; readonly value: number } | undefined;
  readonly parts: ReadonlyArray<StackPart>;
  /** The picture on the plate, which says what kind of layer it is. It takes the place of the parts there. */
  readonly motif?: MotifName | undefined;
}

export interface StackModel {
  readonly title: string;
  readonly eyebrow: string;
  readonly description: string;
  /** From the top down. */
  readonly layers: ReadonlyArray<StackLayer>;
  /** The line between each layer and the one under it, from the top down, by its place in the source. */
  readonly links: ReadonlyArray<{ readonly index: number; readonly from: string; readonly to: string }>;
  readonly warnings: ReadonlyArray<string>;
}

/** What the source gives a subgraph that a flowchart has no use for. */
interface RawGroups {
  readonly links?: ReadonlyArray<{ readonly id: string; readonly url: string }>;
  readonly tooltips?: ReadonlyArray<readonly [string, string]>;
  readonly accTitle?: string;
  readonly accDescr?: string;
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** `240 lines` is 240, `+240 -12` the 252 lines it touches, and `-120` the 120 it takes out. */
export const readSize = (text: string): number | undefined => {
  const n = String.raw`(\d[\d,]*(?:\.\d+)?)`;
  const [, first, second] = new RegExp(`^\\s*[+~−–-]?${n}(?:\\s*[/,]?\\s*[-−–]${n})?`).exec(text) ?? [];
  const read = (s: string | undefined): number => Number((s ?? "0").replaceAll(",", ""));
  return first === undefined ? undefined : read(first) + read(second);
};

/**
 * Reads a flowchart as a stack, one layer on the other. Returns the reason instead when it is not
 * one, so that nothing the source says is left out of the drawing: a flowchart shows it all.
 */
export const stackOf = (
  model: FlowchartModel,
  raw: RawGroups,
  annotations: ArcAnnotations,
  options: { readonly title?: string | undefined; readonly eyebrow?: string | undefined } = {},
): StackModel | string => {
  if (annotations.compare !== undefined) return "it is a before and after comparison";
  if (model.direction !== "TB" && model.direction !== "BT") return `a stack goes up (BT) or down (TB), not ${model.direction}`;
  if (model.clusters.some((c) => c.depth > 1)) return "a layer can't have a subgraph inside it";
  const labelled = model.edges.find((e) => e.label !== undefined);
  if (labelled !== undefined) return `the line from ${labelled.from} to ${labelled.to} has a label`;

  const layerOf = new Map([...model.clusters.map((c) => [c.id, c.id] as const), ...model.nodes.map((n) => [n.id, n.cluster ?? n.id] as const)]);
  const ids = [...new Set(layerOf.values())];
  if (ids.length < 2) return "it has one layer";
  // Every layer has one line in and one out, but for the two at the ends
  const next = new Map<string, { readonly to: string; readonly index: number }>();
  const reached = new Set<string>();
  for (const e of model.edges) {
    const [from, to] = [layerOf.get(e.from)!, layerOf.get(e.to)!];
    if (from === to) return e.from === e.to ? `${from} leads to itself` : `a line joins two parts of ${from}`;
    if (next.get(from)?.to === to) return `more than one line joins ${from} and ${to}`;
    if (next.has(from)) return `${from} leads to more than one layer`;
    if (reached.has(to)) return `more than one line leads to ${to}`;
    next.set(from, { to, index: e.index });
    reached.add(to);
  }
  const first = ids.filter((id) => !reached.has(id));
  if (first.length !== 1) return first.length === 0 ? "its lines go in a circle" : `nothing says which of ${first.join(", ")} is under the other`;
  const order: Array<string> = [];
  const links: Array<{ readonly index: number; readonly from: string; readonly to: string }> = [];
  for (let id: string | undefined = first[0]; id !== undefined; id = next.get(id)?.to) {
    order.push(id);
    const line = next.get(id);
    if (line !== undefined) links.push({ index: line.index, from: id, to: line.to });
  }
  if (order.length < ids.length) return "its lines go in a circle";
  if (model.direction === "BT") {
    order.reverse();
    links.reverse();
  }

  const warnings = [...model.warnings];
  if (model.edges.some((e) => e.focal)) warnings.push("an exploded stack has no focal edges; mark a layer with focal-node");
  const sizeOf = (id: string): StackLayer["size"] => {
    const text = annotations.nodes[id]?.size;
    if (text === undefined) return undefined;
    const value = readSize(text);
    if (value === undefined) warnings.push(`the size of ${id} doesn't start with a number: "${text}"`);
    return value === undefined ? undefined : { text: oneLine(text), value };
  };

  const motifFor = (id: string): MotifName | undefined => {
    const kind = annotations.nodes[id]?.kind;
    const motif = motifOf(kind);
    if (kind !== undefined && motif === undefined && kind.trim().toLowerCase() !== NO_MOTIF) {
      warnings.push(`there is no picture for the kind of ${id}, "${kind}": use one of ${motifNames.join(", ")}, or ${NO_MOTIF}`);
    }
    return motif;
  };

  const layers = order.map((id): StackLayer => {
    const size = sizeOf(id);
    const motif = motifFor(id);
    const node = model.nodes.find((n) => n.id === id);
    if (node !== undefined) {
      const { label, sublabel, tag, role, link, tooltip } = node;
      return { id, label: oneLine(label), sublabel: sublabel && oneLine(sublabel), tag, role, link, tooltip, size, parts: [], ...(motif !== undefined ? { motif } : {}) };
    }
    const hint = annotations.nodes[id];
    const group = model.clusters.find((c) => c.id === id)!;
    const url = raw.links?.find((l) => l.id === id)?.url;
    const role = hint?.role === undefined || hint.role === "focal" ? "backend" : hint.role;
    return {
      id,
      label: group.title,
      sublabel: hint?.sublabel,
      tag: hint?.tag?.toUpperCase(),
      role: group.focal === true ? "focal" : role,
      link: url !== undefined ? safeLink(url, warnings) : undefined,
      tooltip: raw.tooltips?.find(([of]) => of === id)?.[1],
      size,
      ...(motif !== undefined ? { motif } : {}),
      parts: model.nodes
        .filter((n) => n.cluster === id)
        .map((n) => {
          const focal = n.role === "focal";
          if (focal && motif !== undefined) warnings.push(`${n.id} isn't marked focal: the plate of ${id} shows a picture in place of its parts`);
          return { id: n.id, label: oneLine([n.label, n.sublabel ?? ""].join(" ")), focal: focal && motif === undefined };
        }),
    };
  });

  // One line for them all, and none for a faded layer, which is there for context
  const could = layers.flatMap(({ id, label, role }) => {
    const said = annotations.nodes[id]?.kind === undefined && role !== "external" && role !== "optional" ? motifSaidBy(label) : undefined;
    return said === undefined ? [] : [`kind=${said} on ${id}`];
  });
  if (could.length > 0) warnings.push(`a layer can show a picture of its kind, and its label still names its parts: set ${could.join(", ")}, or kind=${NO_MOTIF} to leave a layer as it is`);

  const own = options.title ?? annotations.title ?? (raw.accTitle?.trim() || undefined);
  return {
    title: own ?? `${layers.at(-1)!.label} to ${layers[0]!.label} stack`,
    eyebrow: options.eyebrow ?? annotations.eyebrow ?? "Exploded stack · Arc Diagram",
    description: raw.accDescr?.trim() || `Stack of ${layers.length} layers, from the top: ${layers.map((l) => l.label).join(", ")}.`,
    layers,
    links,
    warnings,
  };
};
