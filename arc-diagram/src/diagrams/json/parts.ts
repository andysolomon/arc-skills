import { boxOf, selectorOf, type DiagramParts } from "../shared/parts.ts";
import { CARD, linkBox, type DocumentLayout } from "./layout.ts";

export const documentParts = (layout: DocumentLayout): DiagramParts => ({
  layout: "graph",
  nodes: layout.cards.map((c) => ({
    id: c.card.id,
    label: c.card.header ?? "",
    kind: "node" as const,
    box: boxOf(c),
    radius: CARD.radius,
    selector: selectorOf(c.card.id, "data-node-id"),
  })),
  edges: layout.links.map((l) => ({ index: l.index, from: l.from, to: l.to, box: linkBox(l), selector: selectorOf(l.index, "data-edge-index") })),
});
