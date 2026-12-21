import { Schema } from "effect";
import type { ActorRole } from "../../themes.ts";

export const FlowDirectionSchema = Schema.Literals(["TB", "BT", "LR", "RL"]);
export type FlowDirection = typeof FlowDirectionSchema.Type;

/** The node shapes the curated renderer draws. Every other Mermaid shape falls back. */
export const FlowShapeSchema = Schema.Literals([
  "rect",
  "round",
  "stadium",
  "diamond",
  "circle",
  "doublecircle",
  "cylinder",
  "subroutine",
  "hexagon",
]);
export type FlowShape = typeof FlowShapeSchema.Type;

/** What an edge ends in: Mermaid's arrowhead, its `o` circle, its `x` cross, or a bare line. */
export const FlowHeadSchema = Schema.Literals(["arrow", "circle", "cross", "none"]);
export type FlowHead = typeof FlowHeadSchema.Type;

/** `invisible` (`~~~`) edges shape the layout and are never drawn. */
export const FlowStrokeSchema = Schema.Literals(["normal", "dotted", "thick", "invisible"]);
export type FlowStroke = typeof FlowStrokeSchema.Type;

export interface FlowNode {
  readonly id: string;
  /** The name. A decision keeps every `<br/>` line here, joined with newlines. */
  readonly label: string;
  /**
   * Lines after the first `<br/>`, joined with newlines, drawn smaller under the label. A
   * decision has none from its text.
   */
  readonly sublabel?: string | undefined;
  readonly shape: FlowShape;
  readonly role: ActorRole;
  /** Small uppercase chip above the label, such as `DB`. */
  readonly tag?: string | undefined;
  /** Id of the innermost subgraph that holds the node. */
  readonly cluster?: string | undefined;
  /** URL from a Mermaid `click` statement. */
  readonly link?: string | undefined;
  readonly tooltip?: string | undefined;
}

export interface FlowEdge {
  /** Position in source order, from 0, the index Mermaid's `linkStyle` uses. */
  readonly index: number;
  readonly from: string;
  readonly to: string;
  readonly label?: string | undefined;
  readonly headStart: FlowHead;
  readonly headEnd: FlowHead;
  readonly stroke: FlowStroke;
  /** Ranks the edge spans at least: Mermaid's link length (`--->` is 2). */
  readonly minlen: number;
  readonly focal: boolean;
}

export interface FlowCluster {
  readonly id: string;
  readonly title: string;
  /** Id of the subgraph that holds this one. */
  readonly parent?: string | undefined;
  /** 1 for a top-level subgraph, 2 for one inside it. */
  readonly depth: 1 | 2;
}

export interface FlowchartModel {
  readonly title: string;
  readonly eyebrow: string;
  readonly description: string;
  readonly direction: FlowDirection;
  readonly nodes: ReadonlyArray<FlowNode>;
  readonly edges: ReadonlyArray<FlowEdge>;
  /** Parents before children. */
  readonly clusters: ReadonlyArray<FlowCluster>;
  /** Things the renderer dropped, such as styles under `--engine curated` or extra focal accents. */
  readonly warnings: ReadonlyArray<string>;
}

/** Most focal nodes and focal edges one flowchart may highlight. */
export const MAX_FOCAL = 2;

/** Above this many nodes a flowchart falls back to Mermaid: split it instead. */
export const MAX_CURATED_NODES = 40;
