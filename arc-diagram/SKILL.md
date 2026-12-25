---
name: arc-diagram
description: Renders Mermaid diagrams into SVG, drawio.svg, HTML, PNG, and text.
disable-model-invocation: true
---

# Arc diagram

Write every diagram in valid Mermaid syntax. Render it through the command line tool in `<skill-dir>`, the `arc-diagram` folder.

## Steps

1. **Check that Mermaid fits the request.** Use this skill for diagrams expressible in Mermaid syntax. Curated styling covers `sequenceDiagram`, `flowchart`, `stateDiagram-v2`, `erDiagram` and `classDiagram`, and all other Mermaid types fall back to `mermaid.render()` with the selected theme. Skip numeric charts such as bar, line, donut, or heatmap figures. Completion: the Mermaid diagram type and output formats (`svg`, `drawio.svg`, `html`, `png`, `ascii`, `ansi`) are chosen.
2. **Write valid Mermaid source.** Put standard Mermaid syntax in a `.mmd` file or pass it on standard input. Keep the syntax valid for stock Mermaid so fallback works without edits. Before adding `%% @arc` comment hints for roles, badges, sublabels, or focal accents, read [references/sequence-spec.md](references/sequence-spec.md), [references/flowchart-spec.md](references/flowchart-spec.md), [references/state-spec.md](references/state-spec.md), [references/er-spec.md](references/er-spec.md) or [references/class-spec.md](references/class-spec.md). Completion: the source parses under standard Mermaid with no custom syntax outside `%% @arc` comments.
3. **Select a theme and color mode.** Pick `arc`, `chalk`, `amber`, `cobalt`, or `ink`. Pick `light`, `dark`, `auto` for SVG and HTML that follow the reader's system, or `both` for `-light` and `-dark` files. Read [references/themes.md](references/themes.md) to compare palettes and actor treatments, or run `node <skill-dir>/src/cli.ts themes`. Completion: a theme slug and color mode are set.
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

   - `--formats ascii,ansi` draws a curated diagram in characters: a `.txt` file, and an `.ans` file in the theme's colors. `--charset ascii` uses `+`, `-` and `|` alone.
   - `--formats parts.json` lists a curated drawing's nodes and lines, with their boxes and CSS selectors, for a tool that builds on the SVG.
   - `--dots` adds a dot pattern to the paper.
   - `--framed` puts a border around the diagram in the HTML.
   - `--fonts system` leaves the fonts out of SVG and HTML, saving about 45 KB each.
   - `--no-legend` omits the legend.
   - `--engine mermaid` renders through `mermaid.js` only.
   - `--engine curated` draws a flowchart, state, entity relationship or class diagram that sets its own styles without them, instead of falling back.
   - `--json` prints the engine, size, warnings and written paths.

   Completion: the command exits 0 and every requested file exists.
5. **Check the rendered output or deliver Mermaid fallback.** Read the PNG, not the SVG or HTML (15 times the tokens or more), to confirm arrows point to the right targets, text does not overlap lifelines or boxes, and contrast holds. If Node 24 or dependencies are missing, return the valid fenced `mermaid` code block and state the exact blocker. Completion: the rendered files pass visual inspection, or the Mermaid source and exact blocker are reported.

## Rules

- **Edit Mermaid, not output files.** Change the `.mmd` source and re-render instead of hand-editing generated SVG or HTML.
- **Keep the Mermaid fallback intact.** Every generated `.svg`, `.drawio.svg`, and `.html` file embeds the original Mermaid source.
- **Write TypeScript with Effect only.** Keep all code inside `<skill-dir>` in `.ts` files built on `effect`, `effect/cli`, `effect/ui`, `effect/ui/html`, and `@effect/platform-node`. Never add `.js`, `.cjs`, or `.mjs` files.
- **Keep focal accents scarce.** Use at most two focal actors or nodes and two focal messages or edges per diagram. Run `node <skill-dir>/src/cli.ts check-contrast` after any theme change.
