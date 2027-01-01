---
name: formal-arc-diagram
description: Checks arc-diagram's claims against its real code - that curated sequence, flowchart, state, entity relationship, class, Gantt and treeView diagrams draw nothing off the canvas, by property tests. Use after a change to arc-diagram's layout, parser or tests, when a claim is stale, or before promising that labels and notes are never cut off.
---

# Formal claims of arc-diagram

Run from the repository root.

```bash
(cd arc-diagram && npm ci)
F=.agents/skills/formal-arc-diagram/scripts/formal.mjs
node $F verify           # check, run and every break, about a minute
```

| Claim | Promise | Checked with |
|---|---|---|
| `nothing-off-canvas` | Every label, note, fragment, group box, activation bar and actor in a curated sequence diagram is drawn inside the canvas. | Property tests, not proof: 1,000 diagrams that fast-check generates from a fixed seed, plus 3 kept counterexamples, through the real Mermaid parser and layout |
| `flowchart-nothing-off-canvas` | Every node, subgraph, title, edge, edge label and legend item in a curated flowchart is drawn inside the canvas. | Property tests, not proof: 1,000 flowcharts from a fixed seed, the same way |
| `state-nothing-off-canvas` | The same for state diagrams, with their markers, notes, composite states and bands. | 1,000 state diagrams, and 1,000 with bands |
| `er-nothing-off-canvas` | The same for entity relationship diagrams, with their cards, crow's feet and self-references. | 1,000 diagrams |
| `class-nothing-off-canvas` | The same for class diagrams, with their cards, namespaces, notes and numbers. | 1,000 diagrams |
| `gantt-nothing-off-canvas` | The same for Gantt charts, with their sections, bars, milestones, markers, ticks and dependencies. | 1,000 diagrams |
| `treeview-nothing-off-canvas` | The same for tree views, with their rows, icons, tags, descriptions, highlights, connectors and legend. | 1,000 diagrams |

The claims run the `properties.test.ts` files in `arc-diagram/test` that `npm test` runs, so there is one copy of each property. `claims/nothing-off-canvas/check.ts` turns each run into `compared <n>`, or `differ <n>` with the shrunk source.

CI runs `verify` after arc-diagram's tests, in `arc-diagram/test/test-ci.sh`. A change to covered code that nobody synced fails CI as `STALE` until someone confirms the claim, as below.

`node $F show` prints what the claim assumes and leaves out. Read it before you repeat the promise to anyone.

## After a change

```bash
node $F check                        # needs nothing installed: is the claim stale
node $F verify nothing-off-canvas
```

- `differ`: the code draws something off the canvas. The output is the smallest diagram fast-check found. Keep it as an example in the regressions block of the claim's test file, and raise the example count in its `run`, then fix the layout. Don't narrow the generator.
- `STALE`: read the diff it names. Update the claim if it no longer describes the code, run `verify`, then `node $F sync nothing-off-canvas`. Sync only what you confirmed.
- A break that no longer fits: its `find` text must be in the code once. When the code around it changes, write the break again so that it makes the same mistake.

To look further than the fixed seed: `(cd arc-diagram && FC_SEED=$RANDOM FC_RUNS=5000 npm test)`.

## Limits

The check reads the layout's rectangles, not the drawn SVG: it trusts that `view.ts` sizes the viewBox to the layout and draws each element inside its rectangle. Text widths are estimates, not real font metrics. Diagrams that fall back to plain Mermaid, and the legend strip of a sequence diagram, are not covered.
