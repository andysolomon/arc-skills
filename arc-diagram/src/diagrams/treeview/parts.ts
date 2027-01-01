import { boxOf, selectorOf, type DiagramParts } from "../shared/parts.ts";
import { ROW_RADIUS, type TreeLayout } from "./layout.ts";

/**
 * Every tree node row and parent-to-child connector edge of a laid-out treeView, with its
 * bounding box and CSS selector in the SVG.
 */
export const treeViewParts = (layout: TreeLayout): DiagramParts => ({
  layout: "graph",
  nodes: layout.rows.map((row) => ({
    id: row.node.id,
    label: row.node.label,
    kind: "node" as const,
    box: boxOf(row.box),
    radius: ROW_RADIUS,
    selector: selectorOf(row.node.id, "data-tree-node-id"),
  })),
  edges: layout.edges.map((edge) => ({
    index: edge.index,
    from: edge.from,
    to: edge.to,
    box: boxOf(edge.box),
    selector: selectorOf(edge.index, "data-tree-edge-index"),
  })),
});
