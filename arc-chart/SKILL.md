---
name: arc-chart
description: Draws numbers as bars, lines, donuts and unit grids.
disable-model-invocation: true
---

# Arc chart

Chart source in, picture out: write the numbers as JSON, and the tool in `<skill-dir>`, the `arc-chart` folder, works out every length and position.

**This or `arc-diagram`?** Here a mark's size or place is a number. When the picture is about what connects to what, or in which order, it is a diagram: `arc-diagram`. It also draws Gantt charts.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Pick the kind.** One number per name: `bars`. The same names before and after: `bars` with a third number. Change over time: `line`. One share of a whole: `donut`, or `units` when the whole is 100 things or fewer and each one counts. One or two numbers need a sentence, not a chart. Completion: the kind is named, with what the reader should see in it.
2. **Write the source**, `<name>.json`, with the numbers as they were given:

   ```json
   { "kind": "bars", "title": "Build time by bundler", "unit": " s", "key": "webpack", "notes": { "webpack": "the long pole" },
     "columns": ["bundler", "build time"], "data": [["esbuild", 1.2], ["Vite", 2.9], ["webpack", 9.8]] }
   { "kind": "bars", "title": "Cold start by region", "unit": " ms", "switch": "Show with the alarm", "data": [["ap-south", 1240, 210], ["us-east", 820, 140]] }
   { "kind": "line", "title": "p95 latency by week", "unit": " ms", "data": [["W1", 420], ["W2", 390], ["W3", 280]] }
   { "kind": "donut", "title": "Line coverage", "part": 18, "whole": 25, "noun": "files" }
   { "kind": "units", "title": "e2e runs", "part": 5, "whole": 60, "noun": "runs", "hit": "failed", "miss": "passed", "tone": "bad" }
   ```

   - **Any kind:** `description`, what it shows, for a screen reader.
   - **Bars and line:** `unit` goes after each number as written, so mind its space; `" run| runs"` gives one and many. `prefix` goes before (`"$"`), `decimals` fixes how many, and `columns` names the columns of the table under the chart.
   - **Bars:** `key` puts one bar in the accent, the one the chart is about. `sort` is `desc` unless you say `asc` or `none`.
   - **Line:** points stand at equal distances. A missing one stays in the list as `["W3", null]`, and the line breaks there. `min` and `max` stretch the axis.
   - **Units:** `tone` is `accent`, `bad`, `ok` or `warn`; `perRow` sets the columns.

   Completion: every number matches where it came from, and `title` says what is measured.
3. **Draw it.** Run `npm install` in `<skill-dir>` when its `node_modules` folder is missing. Then one of:

   ```sh
   node <skill-dir>/src/cli.ts render <name>.json --out-dir <dir>      # .html, .svg and .png
   node <skill-dir>/src/cli.ts embed <page.html> <name>.json [...]     # into your page, where <!-- chart:<name> --> is
   ```

   Take `.html` or `embed` where HTML can go (it has no script): it fits the phone, reads out each point by mouse, touch or keyboard, moves between before and after, and carries a table. Take `.svg` or `.png` for a README, pull request or slide: a still, with both states drawn. `render --help` lists themes, light and dark, and widths. An embedded chart takes its page's colours. For a page made with `arc-html-response`, use that skill's `figure.ts --chart`, which also checks the page. Completion: the command exits 0. Exit 2 names what to fix in the source.
4. **Look at it.** Read the PNG, or a screenshot of the page. Completion: you saw the chart, and it shows what step 1 said.

## Rules

- **Change the source, never the drawing.** Run the command again: `embed` replaces what it put there.
- **On a server,** import `src/index.ts`: `renderFragment(source, id)` and `chartCss(look)` touch no files.
- **Keep the code** on `effect`, `effect/cli`, `effect/ui` and `@effect/platform-node`, in `.ts` files. A test must read each new mark's number back from the drawing.
