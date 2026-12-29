import { around, selectorOf, type DiagramParts } from "../shared/parts.ts";
import { solidBox, type StackLayout } from "./layout.ts";

/** The layers and what is on them. A layer with parts is their group. */
export const stackParts = (layout: StackLayout): DiagramParts => ({
  layout: "graph",
  nodes: layout.layers.flatMap(({ layer, solid, parts, leader }) => [
    {
      id: layer.id,
      label: layer.label,
      kind: parts.length > 0 ? ("group" as const) : ("node" as const),
      box: around([solidBox(solid), leader.to]),
      radius: 0,
      selector: selectorOf(layer.id, "data-node-id"),
    },
    ...parts.map((p) => ({
      id: p.part.id,
      label: p.part.label,
      kind: "node" as const,
      parent: layer.id,
      box: solidBox(p.solid),
      radius: 0,
      selector: selectorOf(p.part.id, "data-node-id"),
    })),
  ]),
  edges: layout.links.map((l) => ({ index: l.index, from: l.from, to: l.to, box: around(l.guides.flat()), selector: selectorOf(l.index, "data-edge-index") })),
});
