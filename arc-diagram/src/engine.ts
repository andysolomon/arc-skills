/** The engines that draw a built-in type with arc-diagram's own layout and view. */
export type CuratedEngine = "curated-sequence" | "curated-flowchart" | "curated-state" | "curated-er" | "curated-class" | "curated-gantt" | "curated-treeview" | "curated-json" | "curated-yaml";

/** Every engine a render can report: a built-in one, an extension's, or Mermaid's own renderer. */
export type RenderEngine = CuratedEngine | `curated-${string}` | "mermaid-fallback";
