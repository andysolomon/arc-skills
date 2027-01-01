/** Largest node count drawn curated (excluding the synthetic `/` root); larger trees fall back to Mermaid. */
export const MAX_CURATED_TREE_NODES = 120;

export interface TreeTextRun {
  readonly text: string;
  readonly bold?: boolean | undefined;
  readonly italic?: boolean | undefined;
  readonly code?: boolean | undefined;
}

export type TreeIconTone = "folder" | "file" | "tech" | "unknown";

export interface TreeResolvedIcon {
  /** Qualified icon name from Mermaid config or annotation (e.g. `mermaid-treeview:folder`, `logos:react`). */
  readonly raw: string;
  /** Canonical built-in glyph id in `icons.ts`, or `"unknown"` when unrecognized. */
  readonly glyph: string;
  readonly tone: TreeIconTone;
}

export interface TreeNode {
  /** Stable unique id (`"root"` for the top `/` row, otherwise Mermaid's `astId` made unique). */
  readonly id: string;
  /** Relative path from root without leading slash (e.g. `my-project/src/App.tsx`, or `""` for root). */
  readonly path: string;
  /** Plain rendered display text (entities decoded, markdown syntax stripped). */
  readonly label: string;
  /**
   * Text drawn beside the icon in SVG when a leading Unicode emoji was lifted into `icon`
   * (e.g. `label: "🚀 rocket-app"`, `svgLabel: "rocket-app"`). Defaults to `label`.
   */
  readonly svgLabel: string;
  /** Styled inline runs when the source used a markdown label, otherwise `undefined`. */
  readonly runs?: ReadonlyArray<TreeTextRun> | undefined;
  readonly directory: boolean;
  /** True for the synthetic top `/` row prepended by Mermaid's treeView model. */
  readonly synthetic: boolean;
  /** 0 for the root `/` row, 1 for top-level entries, 2 for their children, etc. */
  readonly depth: number;
  /** Index of parent in `TreeModel.rows`, or `-1` for the root row. */
  readonly parentIndex: number;
  /** Indices of direct children in `TreeModel.rows`, in source order. */
  readonly childIndices: ReadonlyArray<number>;
  readonly icon?: TreeResolvedIcon | undefined;
  readonly highlighted: boolean;
  readonly tag?: string | undefined;
  readonly description?: string | undefined;
  /** Custom `:::name` class other than `highlight`, preserved as metadata. */
  readonly cssClass?: string | undefined;
}

export interface TreeModel {
  readonly title: string;
  readonly eyebrow: string;
  readonly description: string;
  readonly showIcons: boolean;
  /** Preorder DFS rows starting with the root `/` row at index 0. */
  readonly rows: ReadonlyArray<TreeNode>;
  readonly warnings: ReadonlyArray<string>;
}
