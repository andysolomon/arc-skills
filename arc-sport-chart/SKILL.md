---
name: arc-sport-chart
description: Draws a game's events on its field, court or rink.
disable-model-invocation: true
---

# Arc sport chart

JSON in, picture out, for any sport: what happened on the ground it happened on, or a game's numbers over its clock. `<skill-dir>` is the `arc-sport-chart` folder.

**This or `arc-chart`?** Here a mark has a spot on a ground or a time on a game's clock. Bars, lines and shares of anything else are `arc-chart`.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Pick the kind.** Where things happened: `events`. How many by area: `zones`. Too many to count: `density`, or `surface` as hills. How players and the ball moved: `tracks`. A number through the game, such as a chance to win: `timeline`. The score by period: `periods`. One side against the other: `compare`. Several charts in turn, to post or film: `story`. Completion: the kind is named, with what the reader should see in it.
2. **Write the source**, `<name>.json`. `node <skill-dir>/src/cli.ts kinds` says what each kind takes and how each ground is measured, and `<skill-dir>/examples` has one of each to copy. Give spots as the data has them: `extent` and `yUp` say how its numbers run. Completion: every number matches where it came from, and `title` says what is shown.
3. **Draw it.** Run `npm install` in `<skill-dir>` when it has no `node_modules`. Then:

   ```sh
   node <skill-dir>/src/cli.ts render <name>.json --out-dir <dir>   # .html, .svg and .png
   node <skill-dir>/src/cli.ts gallery <a>.json <b>.json -o <dir>   # many charts on one page
   ```

   `render --help` lists formats, themes and widths. `-f mp4` films `tracks`, a `surface` or a `story`; `--at` draws one second. Completion: the command exits 0. Exit 2 says what to fix, and a `note:` says what was left out.
4. **Look at it.** Read the PNG. Completion: you saw the chart, and it shows what step 1 said.

## Rules

- **Change the source, never the drawing.**
- **Colour is the side and shape is the result.** Neither one says good or bad.
- **Draw what the data records.** Where it has a lane or a zone and no spot, use `zones` or the `plane` ground, and say so in `note`.
- **A real team** gets no logo, and its own colour only when the user gives it.
- **On a server,** import `src/index.ts`: `renderFigure(source)` and `chartCss(look)` touch no files.
- **Keep the code** on `effect`, `effect/cli`, `effect/ui` and `@effect/platform-node`, in `.ts` files. A test must read each new mark's number back from the drawing.
