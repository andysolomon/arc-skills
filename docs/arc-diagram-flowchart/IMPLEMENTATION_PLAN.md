# Plan: a curated flowchart renderer for arc-diagram

Status: all phases done 2026-12-20. [progress.txt](progress.txt) has the log. The full plan, with the options weighed, is in this file's git history at `5225d2f`.

What it draws and what falls back: [flowchart-spec.md](../../arc-diagram/references/flowchart-spec.md).

## Decisions

1. **Layout engine: `elkjs`**, after starting on dagre. It routes at right angles, spreads edges along a node's side and places labels. The cost is a large bundle, an async API, and no effect from longer links.
2. **A source's own styles fall back to Mermaid**, so nobody's colors are dropped silently. `--engine curated` overrides that.
3. **diagram-design's rules**: a straight main path, dead ends beside their decision, labels off the line, and shapes that say what they are.

## Known limits

- A main exit that leaves a subgraph can jog a little.
- A side branch of two or more nodes keeps its elbow; only a single dead end sits beside its decision.
- The draw.io export leaves out the legend. It was checked in draw.io's viewer, not in the app.
