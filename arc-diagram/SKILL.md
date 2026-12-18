---
name: arc-diagram
description: Renders Mermaid diagrams into SVG, drawio.svg, HTML, and PNG with curated diagram-design themes using Effect TS and Effect UI, and falls back to mermaid.js for diagram types without a custom renderer. Use when the user asks for a sequence diagram, a Mermaid diagram exported to SVG, draw.io SVG, HTML, or PNG, or a styled diagram that uses diagram-design themes without depending on the diagram-design skill. Skip for numeric data charts and prose replies with no diagram.
---

# Arc diagram

Write every diagram in valid Mermaid syntax. Render it through the Effect TS and Effect UI command line tool in `<skill-dir>`, where `<skill-dir>` is the `arc-diagram` folder.

## Steps

1. **Check that Mermaid fits the request.** Use this skill for diagrams expressible in Mermaid syntax. Curated styling covers `sequenceDiagram`, and all other Mermaid types fall back to `mermaid.render()` with the selected theme. Skip numeric charts such as bar, line, donut, or heatmap figures. Completion: the Mermaid diagram type and output formats (`svg`, `drawio.svg`, `html`, `png`, or a subset) are chosen.
2. **Write valid Mermaid source.** Put standard Mermaid syntax in a `.mmd` file or pass it on standard input. Keep the syntax valid for stock Mermaid so fallback works without edits. Read [references/sequence-spec.md](references/sequence-spec.md) before adding `%% @arc` comment hints for actor roles, badges, sublabels, or focal messages. Completion: the source parses under standard Mermaid with no custom syntax outside `%% @arc` comments.
3. **Select a theme and color mode.** Pick `editorial`, `blueprint`, `graphite`, `mono-print`, `arc-postplan`, or `terminal`. Pick `light`, `dark`, `auto` for system-aware SVG and HTML using `prefers-color-scheme`, or `both` to emit `-light` and `-dark` files together. Read [references/themes.md](references/themes.md) to compare palettes and actor treatments, or run `node <skill-dir>/src/cli.ts themes`. Completion: a theme slug and color mode are set.
4. **Render the outputs.** Run `npm install` inside `<skill-dir>` if `node_modules` does not exist. Then run the renderer:

   ```sh
   node <skill-dir>/src/cli.ts render <diagram.mmd> \
     --out-dir <out-dir> \
     --name <stem> \
     --theme editorial \
     --mode light \
     --formats svg,drawio.svg,html,png
   ```

   Optional flags:

   - `--dots` adds a 22 by 22 dot pattern to the paper background.
   - `--framed` wraps the SVG inside a bordered container in the HTML output.
   - `--fonts web` adds a Google Fonts stylesheet link to the HTML output instead of offline system fonts.
   - `--no-legend` omits the bottom legend strip.
   - `--engine mermaid` skips the curated sequence renderer and renders through `mermaid.js`.
   - `--json` prints a JSON report of the engine, dimensions, warnings, and written paths.

   Completion: the command exits 0 and every requested output file exists on disk.
5. **Check the rendered output or deliver Mermaid fallback.** Inspect the generated PNG or HTML file to confirm arrows point to the right targets, text does not overlap lifelines or boxes, and contrast holds. If Node 24 or dependencies are missing and the command cannot run, return the valid fenced `mermaid` code block and state the exact blocker. Completion: the rendered files pass visual inspection, or the Mermaid source and exact blocker are reported.

## Rules

- **Edit Mermaid, not output files.** Change the `.mmd` source and re-render instead of hand-editing generated SVG or HTML.
- **Keep the Mermaid fallback intact.** Every generated `.svg`, `.drawio.svg`, and `.html` file embeds the original Mermaid source, and unsupported diagram types fall back to themed `mermaid.render()`.
- **Write TypeScript with Effect only.** Keep all code inside `<skill-dir>` in `.ts` files built on `effect`, `effect/cli`, `effect/ui`, `effect/ui/html`, and `@effect/platform-node`. Never add `.js`, `.cjs`, or `.mjs` files.
- **Keep focal accents scarce.** Use at most two focal actors and two focal messages per diagram. Run `node <skill-dir>/src/cli.ts check-contrast` after any theme change.
