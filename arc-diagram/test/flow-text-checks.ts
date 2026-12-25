import type { FlowchartLayout } from "../src/diagrams/flowchart/layout.ts";
import { markOf } from "../src/diagrams/flowchart/text.ts";
import type { TextScene } from "../src/text/scene.ts";

/** The text a flowchart or state diagram has to show: each line of each node, each title and each edge label. */
export const flowTexts = (l: FlowchartLayout): ReadonlyArray<string> => [
  ...l.nodes.flatMap((n) => [...n.labelLines, ...n.sublabelLines, ...(n.node.tag !== undefined ? [n.node.tag] : [])]),
  ...l.clusters.map((c) => c.cluster.title),
  ...(l.bands ?? []).map((b) => b.band.title),
  ...l.edges.flatMap((e) => (e.label !== undefined && e.edge.stroke !== "invisible" && e.points.length >= 2 ? [e.edge.label ?? e.label.text] : [])),
];

/**
 * Whether a flowchart or state diagram drawn in characters shows every arrowhead: one for each
 * end of an edge that has one, none hidden under a box, a label or another line. Lines that reach
 * a one-character marker together may share a head, and the marker has at least one.
 */
export const flowArrowProblems = (l: FlowchartLayout, scene: TextScene): ReadonlyArray<string> => {
  const text = scene.render({ charset: "unicode" });
  const marks = new Set(l.nodes.filter((n) => markOf(n) !== undefined).map((n) => n.node.id));
  const atMark = new Map<string, number>();
  let wanted = 0;
  for (const e of l.edges) {
    if (e.edge.stroke === "invisible" || e.points.length < 2) continue;
    for (const [head, id] of [[e.edge.headStart, e.edge.from], [e.edge.headEnd, e.edge.to]] as const) {
      if (head !== "arrow") continue;
      wanted += 1;
      if (marks.has(id)) atMark.set(id, (atMark.get(id) ?? 0) + 1);
    }
  }
  const shared = [...atMark.values()].reduce((sum, n) => sum + n - 1, 0);
  const drawn = [...text].filter((ch) => "►◄▲▼".includes(ch)).length;
  return drawn <= wanted && drawn >= wanted - shared ? [] : [`${wanted} arrowheads, of which ${shared} may be shared, and ${drawn} drawn:\n${text}`];
};
