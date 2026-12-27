---
name: arc-chart
description: Draws Mermaid's bar, line, pie, radar and quadrant charts from numbers.
disable-model-invocation: true
---

# Arc chart

Mermaid in, picture out: write a standard `xychart`, `pie`, `radar-beta` or `quadrantChart`, and the tool in `<skill-dir>`, the `arc-chart` folder, draws it. The source still draws wherever Mermaid does.

**This or `arc-diagram`?** Here a mark's size or place is a number. When the picture is about what connects to what, or in which order, it is a diagram: `arc-diagram`. It also draws Gantt charts and Mermaid's other charts, such as Sankey and treemap.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Pick the kind.** One number per name: `bar`, with `xychart horizontal` when the names are long. Change over time: `line`. Parts of a whole: `pie`, which comes out as a ring. A few things scored on the same 3 to 12 axes: `radar-beta`, with `max` as the top of the scale; the order of the axes changes its shape, so to compare exact numbers use bars. Things placed by two judgements, such as effort and value: `quadrantChart`, each from 0 to 1. Up to 6 series, slices or curves. One or two numbers need a sentence, not a chart. Completion: the kind is named, with what the reader should see in it.
2. **Write the source**, `<name>.mmd`, with the numbers as they were given. Quote any text with a space in it:

   ```mermaid
   xychart
       %% @arc unit: ms
       title "Latency by week"
       x-axis [W1, W2, W3, W4]
       line p50 [120, 118, 104, 92]
       line p95 [420, 390, 300 "new cache", 280]
   ```

   What Mermaid has no words for goes in comments, which it skips. Use only what you need:

   | Hint | For | What it does |
   |---|---|---|
   | `%% @arc focal: webpack` | all | the accent, on the bar, series, slice, curve or point the chart is about |
   | `%% @arc unit: ms` | all but `quadrantChart` | goes after each number; `run\|runs` gives one and many |
   | `%% @arc prefix: $`, `decimals: 2` | the same | goes before each number; fixes its decimals |
   | `%% @arc note webpack: the long pole` | bars | a few words under one name |
   | `%% @arc switch: Show with the fix` | two `bar` lines | one set of bars that moves from the first numbers to the second |
   | `%% @arc sort: desc` | bars | or `asc`; without it they stay in your order |
   | `%% @arc gap: W3` | `xychart` | no data there; write 0 in its place |
   | `%% @arc units`, `tone: bad` | `pie` | one cell for each thing, 100 at most; `bad`, `ok` or `warn` colours the focal slice |

   Completion: every number matches where it came from, and `title` says what is measured.
3. **Draw it.** Run `npm install` in `<skill-dir>` when its `node_modules` folder is missing. Then one of:

   ```sh
   node <skill-dir>/src/cli.ts render <name>.mmd --out-dir <dir>      # .html, .svg and .png
   node <skill-dir>/src/cli.ts embed <page.html> <name>.mmd [...]     # into your page, where <!-- chart:<name> --> is
   ```

   Take `.html` or `embed` where HTML can go: it has no script, fits the phone, reads out each point and carries a table. Take `.svg` or `.png` for a README, pull request or slide. `render --help` lists themes, light and dark, and widths. Embedded, a chart takes its page's colours. For a page made with `arc-html-response`, use that skill's `figure.ts --chart`, which also checks the page. Completion: the command exits 0. Exit 2 says what to fix, and a `note:` says what was drawn differently from what you wrote.
4. **Look at it.** Read the PNG, or a screenshot of the page. Completion: you saw the chart, and it shows what step 1 said.

## Rules

- **Change the source, never the drawing.** Run the command again: `embed` replaces what it put there.
- **Bars start at zero,** whatever the `y-axis` says. For a small change on a large number, draw a line.
- **On a server,** import `src/index.ts`: `renderFragment(source, id)` and `chartCss(look)` touch no files.
- **Keep the code** on `effect`, `effect/cli`, `effect/ui` and `@effect/platform-node`, in `.ts` files. A test must read each new mark's number back from the drawing.
