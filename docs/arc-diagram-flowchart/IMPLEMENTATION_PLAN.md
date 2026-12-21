# Plan: a curated flowchart renderer for arc-diagram

Status: decisions taken 2026-12-20 (all three recommendations). Phase 1 done, uncommitted.

## Goal

`flowchart` and `graph` sources render through arc-diagram's own renderer, as sequence diagrams do:
the arc themes, focal accents, a legend, real draw.io shapes, and a property test that keeps
everything on the canvas. Today they go to themed `mermaid.render()`, and the `drawio.svg` holds
only a text box with the Mermaid source in it (`src/export/drawio.ts`, `buildFallbackMxFile`).

Done means:

- `docs/delivery-skills-flow.mmd` renders curated in all four formats, and the PNG passes a look.
- The `drawio.svg` opens in draw.io with one shape per node, one container per subgraph and edges
  attached to their nodes.
- A `flowchart-nothing-off-canvas` claim holds in `formal-arc-diagram`, run in CI.
- Anything outside the supported set still falls back to Mermaid, with the reason in `--json`.

## What we found

- Mermaid 13's `prepare()` returns a clean model for flowcharts. `graph` and `flowchart` both
  report `diagramType` `flowchart-v2`. The model holds `direction`, `vertices` (id, text,
  `labelType`, `type` = shape or `null` for a plain box, `styles`, `classes`, `link`), `edges`
  (start, end, `type` such as `arrow_point`, `arrow_open`, `arrow_cross`, `arrow_circle`,
  `double_arrow_point`, `stroke` = `normal` | `dotted` | `thick` | `invisible`, text, `labelType`,
  `length`), `subgraphs` (id, title, `dir`, `nodes`), `classes`, `links`, `accTitle`, `accDescr`.
- An edge to a subgraph shows up as a vertex with the subgraph's id (`E --> X`).
- Mermaid doesn't export its layout. `mermaid/layout-parts` exposes only loaders.
- A spike with `@dagrejs/dagre` 3.1.5 (the engine Mermaid uses by default) in the scratchpad
  laid out a compound graph with a cluster. It gave the same result on two runs. It ships ESM and
  its own `.d.ts`. It has two gaps: it reserves no room for a cluster's title, and its edge points
  are polylines, not orthogonal routes.

## Scope of version 1

Curated:

- Directions `TB`/`TD`, `BT`, `LR`, `RL`.
- Shapes: plain box (`null`/`square`), `round`, `stadium`, `diamond`, `circle`, `doublecircle`,
  `cylinder`, `subroutine`, `hexagon`. A `<br/>` in a label becomes a sublabel, as it does for
  sequence participants.
- Edges: every `type` above, the `normal`/`dotted`/`thick` strokes, `invisible` edges as layout-only
  constraints, edge labels, and `length` as extra ranks (`minlen`).
- Subgraphs nested up to two levels deep, with titles.
- `click` links become `<a>` around the node in SVG and HTML.
- `accTitle` and `accDescr`.

These fall back to Mermaid, with a `CuratedRenderUnsupportedError` reason:

- Any other shape (`lean_right`, `odd`, `doc`, the `@{ shape: … }` catalogue).
- Markdown labels (`labelType: markdown`).
- A subgraph with its own `direction`, an edge to or from a subgraph, or subgraphs nested deeper
  than two levels.
- `style`, `classDef`/`class`, `linkStyle` (decision 2).
- More than 40 nodes. The skill tells people to split well before that.

## `%% @arc` comments for flowcharts

These reuse the sequence vocabulary and `actorTreatment` in `src/themes.ts`, so every theme
already has the colors:

- `%% @arc node <id> role=<focal|backend|store|external|input|optional|security> tag=<TEXT>`
- `%% @arc focal-node <id>[, <id>]`: at most two.
- `%% @arc focal-edge <from>-><to>`: at most two.
- Shared comments that already exist: `title`, `eyebrow`, `theme`, `mode`, `dots`, `legend`.

Default roles: `cylinder` → `store` with tag `DB`, everything else → `backend` with no tag. Only
the comments above add accents.

## Design

New folder `src/diagrams/flowchart/` laid out like `sequence/`:

| File | Job |
|---|---|
| `model.ts` | Effect `Schema` types: `FlowNode` (id, label, sublabel, shape, role, tag, cluster, link), `FlowEdge` (from, to, label, head at each end, stroke, minlen, focal), `FlowCluster` (id, title, parent, children), `FlowchartModel` (direction, title, eyebrow, description). |
| `normalize.ts` | Mermaid model + annotations → `FlowchartModel`. Fails with `CuratedRenderUnsupportedError` on anything outside the v1 scope. |
| `layout.ts` | Sizes nodes with `estimateTextWidth`, runs ELK (dagre until phase 4b), snaps to the 4 px grid, places cluster titles, edge labels and the legend, and computes the canvas. Returns rectangles only, as `layoutSequenceDiagram` does, so the property test can read them. |
| `view.ts` | Effect UI `Html` SVG: shapes, edges with rounded bends, arrowheads, cluster frames, legend, dots, the `prefers-color-scheme` dark CSS, and the embedded Mermaid source. |
| `drawio.ts` | `mxfile` with a vertex per node (shape styles `rhombus`, `ellipse`, `cylinder3`, `hexagon`, `process`, rounded), a container per cluster (`container=1`, children with relative coordinates) and an edge per edge with `source`, `target` and the waypoints. |

Cluster titles: the first plan was a dummy title node per cluster joined by invisible edges.
It was dropped in phase 4. Every variant of it broke dagre's stacking of subgraphs: they came
out side by side, with long diagonal edges across the canvas. dagre now runs with no title
nodes. Afterwards the layout opens a title band above each cluster by shifting everything past
a cut line (`insertSpace`, monotonic, so nothing that was apart can meet). It widens clusters
whose title is wider than they are the same way. When dagre puts a node outside its subgraph
and growing the subgraph would swallow a foreign node, the layout declines and the pipeline
falls back to Mermaid. That happens in about 1 in 2,000 generated sources.

Shared changes:

- Move `estimateTextWidth`, `snap4`/`round4`, the dot pattern and the legend primitives into
  `src/diagrams/shared/`. The `nothing-off-canvas` claim maps anchors in
  `sequence/layout.ts`, so this marks it `STALE`. Confirm the anchors still match, re-run
  `verify` and `sync` it in the same PR.
- Widen the engine union `"curated-sequence" | "mermaid-fallback"` in `pipeline.ts` and
  `registry.ts` to include `"curated-flowchart"`.
- `renderDiagramHtml` takes `curatedSequence: SequenceSvgProps`. Replace it with a renderer-neutral
  `curated: { view, darkCss }` so HTML doesn't need to know each type.
- Register under `flowchart-v2` in `CURATED_RENDERERS`.

## Phases

Each phase is one PR. `npm run check` and `formal.mjs verify` pass after every one.

1. **Groundwork. Nothing changes for users.** Add `@dagrejs/dagre`. Extract `shared/`. Widen the
   engine type. Make `renderDiagramHtml` neutral. Re-sync the sequence claim. Sequence SVG output
   is byte-identical before and after: add a snapshot test of `examples/*.mmd` first to prove it.
   Done: legend primitives stayed in `sequence/`, because their items are sequence-specific.
   They move in phase 3 once the flowchart legend shows what the two share. `export/svg.ts` is
   neutral too: `renderSequenceSvgString` became `renderCuratedSvgString`, which takes a
   `CuratedView`.
2. **Model and normalize.** `model.ts`, `normalize.ts`, the flowchart `%% @arc` comments in
   `parser/annotations.ts`, and every fallback trigger. Unit tests: each shape, edge type and
   stroke; subgraph membership; each fallback reason; focal caps.
3. **Layout.** dagre wrapper, cluster title bands, edge labels, minlen, all four directions,
   legend, canvas. New `test/flowchart-properties.test.ts` with fast-check (fixed seed, 1,000 runs).
   It generates 1 to 12 nodes with every v1 shape and long, CJK and Cyrillic labels, edges of
   every type with and without labels, subgraphs two deep, and every direction. Properties:
   - Every node, cluster, title, edge point, edge label and legend item lies inside the canvas.
   - No two node boxes overlap, and no edge label overlaps a node.
   - Every node lies inside each cluster that holds it. Sibling clusters don't overlap.
   - Each edge starts on its source's border and ends on its target's, within 1 px.
   - The same source gives the same layout twice.
4. **View and registration.** `view.ts`, the registry entry, so flowcharts go curated from here.
   Pipeline test: `docs/delivery-skills-flow.mmd` → engine `curated-flowchart`, four files. Render
   it in every theme in light and dark, look at the PNGs, and run `check-contrast`.
   Done: the flowchart legend stays apart from sequence's (its items differ, and the shared row
   placement is a few lines). Edge-label and title backings layer the same paints as the
   cluster, so resvg blends them identically. Titles draw after edges. draw.io still uses the
   one-box fallback `mxfile` until phase 5. Snapshots: the two flowchart fallback cases now
   force `engine: "mermaid"`, and three curated cases were added.
4b. **Match diagram-design's flowchart rules.** Added 2026-12-20, after comparing a render of
   diagram-design's reference flowchart (`type-flowchart.md`, connector rules in its SKILL.md
   §6) with ours. Each rule becomes a property in `test/flowchart-properties.test.ts`.
   1. **Orthogonal routing.** Every edge is horizontal and vertical segments with rounded
      elbows (r = 8). Edges on one side of a node each get their own attach point. No edge
      runs behind a node it doesn't connect, and no two edges share a stretch of line.
      Engine: ELK (`elkjs`, layered, `edgeRouting: ORTHOGONAL`,
      `hierarchyHandling: INCLUDE_CHILDREN`) replaces dagre; see Decisions. ELK's ends sit on
      the bounding box, so each end is pushed along its first segment onto the drawn outline.
      Subgraph titles are top padding (ELK node labels either reserved a left column or
      didn't widen the subgraph); a subgraph narrower than its title is widened on another
      pass. Self-loops are drawn by the layout itself, with ELK keeping their room free.
      Done 2026-12-20.
   2. **A straight main path.** Each node's main exit stays in one line, and a diamond's other
      exits leave from its side vertices. The main exit is the focal edge, else the exit that
      leads to the focal path, else the one with the longest way still to go; ties keep source
      order. Main exits get ELK `priority.straightness`. A diamond with two or more exits gets
      fixed-side ports: the main exit straight ahead, the others alternating over the free
      sides (a side a self-loop uses is not free). Side ports are a nicety: when the layout
      they lead to can't be used, the chart is laid out again without them. Known limit: an
      exit that crosses a subgraph boundary can still jog (ELK's Brandes–Köpf placement;
      network simplex straightened it but spread the delivery flow and bent other edges).
      A side exit to a dead end (no other edges, same subgraph, the only exit on that side)
      puts that node beside the decision, on its row, with one straight edge, as
      diagram-design's reference does. ELK always puts a target in a later layer, so the layout
      places these nodes itself and ELK only keeps their room free, as for self-loops. A side
      exit that leads on keeps its elbow. Done 2026-12-20.
   3. **Labels beside the line.** Each edge label sits beside one of its own segments, never
      on a stroke. The layout places it after routing, not ELK: longest segment first, nearest
      its middle, right of a vertical run or above a horizontal one before the other side,
      keeping off nodes, subgraph titles, other labels and every line. The backing sits 2px
      from the line, so the text is 10px away. A label with no such spot fails the layout
      (and so falls back as above). Done 2026-12-20.
   4. **Line breaks in diamonds.** In a diamond, `<br/>` breaks the name onto a new line: a
      question over two lines is still one question. Every other shape keeps its mono
      sublabel. (Planned for circles and stadiums too, but diagram-design's reference gives
      its terminals mono sublabels: "One-off / keep manual".) Done 2026-12-20.
   5. **The shape tells you the type.** Start/end shapes (stadium, circle) without a role of
      their own get a quiet tint, contrast-checked in every theme. A chart with two or more
      kinds of shape lists each in the legend, drawn small: "Start / end", "Step", "Decision",
      "Data store", "Subroutine", "Preparation". Done 2026-12-20.
   6. **Name weight.** Names asked for 600 but rendered regular in PNGs on macOS: resvg found
      no family in the font stack, and its last resort ignores weight. `sans-serif` now maps
      to a family each platform ships (Helvetica Neue, Arial, Liberation Sans). This changes
      sequence-diagram PNGs too. Done 2026-12-20.

5. **draw.io.** `drawio.ts`. Test: the `mxfile` parses. Vertex count = nodes + clusters, edge count
   = visible edges, and every edge has a `source` and `target` that exist. Open one in draw.io by
   hand once.
   Done 2026-12-20. Subgraphs are containers holding their members, edges attach where the
   drawing attaches them, links and tooltips carry over, and tints are blended to solid colors
   (draw.io styles take no alpha). The legend is not exported. Checked in draw.io's own viewer
   script rather than the app, which isn't installed here.
6. **Claim, evals, docs.**
   - `formal-arc-diagram`: add a `flowchart-nothing-off-canvas` claim with `check.ts`, `claim.json`
     and breaks (for example, drop the cluster title band, or skip edge-label bounds), and add its
     row to the skill's table.
   - `evals/evals.json`: the flowchart fallback eval becomes a `stateDiagram-v2` fallback. Add a
     curated flowchart eval (subgraphs and focal node, cobalt dark) and one that checks a `classDef`
     source falls back with its reason reported.
   - Write `references/flowchart-spec.md`. Update the fallback list in `references/sequence-spec.md`.
     In `SKILL.md` step 1, name flowcharts as curated.
   - Add `examples/ingest-pipeline.mmd`. Re-render `docs/delivery-skills-flow.svg` with the curated
     engine for the README.

## Risks

- **Cluster titles.** dagre has no notion of them. Settled in phase 4: space is inserted after
  layout, and the property test checks titles stay inside their cluster and clear of every
  label and node.
- **Edge-label collisions.** dagre places labels as zero-rank dummies, which normally keeps them
  clear. The overlap property checks it.
- **Text width is an estimate.** The same limit as sequence: wide fonts can run past a box by a
  few pixels. Pad boxes by 16 px and say so in the claim's `assumptions`.
- **dagre 3 is ESM with its own types.** The spike loaded it. Check that `tsc --noEmit` accepts
  its `.d.ts` under the repo's strict settings in phase 1, before anything depends on it.

## Decisions

Taken 2026-12-20: dagre, fall back on `style`/`classDef`/`linkStyle` (with `--engine curated`
to force), and polylines with rounded bends. The options weighed are kept below.

Revised 2026-12-20 for phase 4b: the layout engine becomes `elkjs`, and edges become orthogonal.
diagram-design's connector rules ask for right angles only, separate attach points and labels
beside the line. A spike of ELK on `delivery-skills-flow`, `ingest-pipeline` and the
diagram-design reference flowchart routed all three orthogonally, placed labels beside their
edges, reserved subgraph titles and drew the "approved" back edge as a tight loop where dagre
detoured. Each layout took about 60 ms. Writing our own router on top of dagre's points would
have meant building port fanning, track assignment and label placement by hand. Costs: 1.6 MB
bundled JS (8 MB unpacked, about the same as Mermaid's ELK plugin), an async API (wrapped in
`Effect.tryPromise`), EPL-2.0 licence, and Mermaid's `minlen` (longer links) is lost because
ELK has no equivalent.


1. **Layout engine.** Recommended: `@dagrejs/dagre`. It's synchronous, deterministic, about 1.4 MB
   and is what Mermaid uses, so layouts look familiar. `elkjs` routes edges better (orthogonal
   routes, ports) but is 8 MB, async and GWT-compiled. A hand-written layered layout needs no
   dependency but is the biggest job of the lot.
2. **`style`, `classDef`, `linkStyle`.** Recommended: fall back to Mermaid so the colors people
   wrote aren't dropped, and let `--engine curated` force the curated look with a warning that
   lists what was ignored. The other options are mapping fill and stroke onto the theme (this
   fights the contrast checks) or always ignoring them with a warning.
3. **Edge look.** Recommended: dagre's polyline with rounded corners at each bend, which is crisp
   like the sequence arrows. The other options are Mermaid-style smooth curves (`curveBasis`) or
   true orthogonal routing (needs ELK, or a router of our own as later work).
