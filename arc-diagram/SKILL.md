---
name: arc-diagram
description: Renders Mermaid diagrams into SVG, drawio.svg, HTML, PNG, and text.
disable-model-invocation: true
---

# Arc diagram

Write every diagram in valid Mermaid syntax. Render it through the command line tool in `<skill-dir>`, the `arc-diagram` folder.

## Steps

1. **Check that Mermaid fits the request.** Curated styling covers `sequenceDiagram`, `flowchart`, `stateDiagram-v2`, `erDiagram`, `classDiagram`, `gantt` and `treeView`, and Mermaid draws the others in the selected theme. Skip numeric charts, radar and quadrant. Completion: the Mermaid diagram type and output formats are chosen.
2. **Write valid Mermaid source.** Put standard Mermaid syntax in a `.mmd` file or pass it on standard input. Before adding `%% @arc` comment hints for roles, badges, sublabels, or focal accents, read [references/sequence-spec.md](references/sequence-spec.md), [references/flowchart-spec.md](references/flowchart-spec.md), [references/state-spec.md](references/state-spec.md), [references/er-spec.md](references/er-spec.md), [references/class-spec.md](references/class-spec.md), [references/gantt-spec.md](references/gantt-spec.md) or [references/treeview-spec.md](references/treeview-spec.md). Completion: the source parses under standard Mermaid with no custom syntax outside `%% @arc` comments.
3. **Select a theme and color mode.** Pick `light`, `dark`, `auto` for SVG and HTML that follow the reader's system, or `both` for `-light` and `-dark` files. [references/themes.md](references/themes.md) compares the themes. Completion: a theme slug and color mode are set.
4. **Render the outputs.** Run `npm install` inside `<skill-dir>` if `node_modules` does not exist. Then run the renderer:

   ```sh
   node <skill-dir>/src/cli.ts render <diagram.mmd> \
     --out-dir <out-dir> \
     --name <stem> \
     --theme arc \
     --mode dark \
     --formats svg,drawio.svg,html,png
   ```

   Optional flags:

   - `--formats unicode,ansi` (or `ascii,ansi`) draws any diagram in characters (curated or Mermaid fallback): a `.txt` file, and an `.ans` file in the theme's colors. `--charset unicode` (default) uses box-drawing characters; `--charset ascii` uses 7-bit `+`, `-` and `|` only.
   - `--formats parts.json` lists a curated drawing's nodes and lines, with their boxes and CSS selectors, for a tool that builds on the SVG.
   - `--dots` adds a dot pattern to the paper.
   - `--framed` puts a border around the diagram in the HTML.
   - `--fonts system` leaves the fonts out of SVG and HTML, saving about 45 KB each.
   - `--no-legend` omits the legend.
   - `--engine mermaid` renders through `mermaid.js` only.
   - `--engine curated` draws a flowchart, state, entity relationship or class diagram that sets its own styles without them, instead of falling back.
   - `--json` prints the engine, size, warnings and written paths.

   Completion: the command exits 0 and every requested file exists.
5. **Check the output.** Read the PNG (or `.txt` for text output), not the SVG or HTML (15 times the tokens or more), to confirm arrows point to the right targets, text does not overlap lifelines or boxes, and contrast holds. If Node 24 or dependencies are missing, return the valid fenced `mermaid` code block and state the exact blocker.

## Review and share

Only when the user asks, because these upload the source to arc-diagram-web:

- `cli.ts review <diagram.mmd> --proposed <new.mmd> --from <your name>` prints an address and waits. Run it in the background and give the user the address. There they keep, drop or comment on each change; then it saves what they kept and prints what they said. If it stops first, run it again. In the new file, `%% @arc change "Title": NodeA, A->B | why` groups and explains changes.
- `cli.ts link <diagram.mmd>` makes or updates a page that walks through the diagram, and prints its address and a README picture. `%% @arc step A->B: Title | detail` sets the steps. `--delete` removes it.

## Extensions

An extension adds a diagram type or a theme: `-x <skill-dir>/extensions/git-graph.ts` draws a `gitGraph`. [src/extension.ts](src/extension.ts) says how to write one and where to put it, and `cli.ts extensions` lists what is loaded. A project's extensions run with the user's permissions: run `extensions trust` only when the user asks.

## Rules

- **Edit Mermaid, not output files.** Change the `.mmd` source and re-render instead of hand-editing generated SVG or HTML.
- **Keep the Mermaid fallback intact.** Every generated `.svg`, `.drawio.svg`, and `.html` file embeds the original Mermaid source.
- **Write TypeScript with Effect only.** Keep all code inside `<skill-dir>` in `.ts` files built on `effect`, `effect/cli`, `effect/ui`, `effect/ui/html`, and `@effect/platform-node`. Never add `.js`, `.cjs`, or `.mjs` files.
- **Say what the legend means here.** Replace general names such as "Dotted link" or "Focal path" with the diagram's own terms: `%% @arc legend "Dotted link"="Async"`. For a change, use a before/after flowchart, not two diagrams, and for layers an exploded stack ([references/flowchart-spec.md](references/flowchart-spec.md)).
- **Accent one main path.** Use `focal-edge` on up to four main-path edges and `focal-node` on 1–2 key nodes; leave clients, gateways and side branches plain. In comparisons, use `==>` for an unchanged main path. Run `node <skill-dir>/src/cli.ts check-contrast` after theme changes.
