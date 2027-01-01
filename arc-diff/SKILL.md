---
name: arc-diff
description: Renders git diffs with +/- file bars and code hunks.
disable-model-invocation: true
---

# Arc diff

Unified diff in, picture out: feed `git diff`, `git show`, a `.diff`/`.patch` file, or `git diff --numstat` to `<skill-dir>` (`arc-diff`). Shares `arc-diagram` and `arc-chart` themes (`arc`, `chalk`, `amber`, `cobalt`, `ink`) and `arc-design` tokens.

**This, `arc-diagram`, or `arc-chart`?** Use `arc-diff` for real git diffs (file `+`/`-` bars and `+`/`-` code hunks). Architectural before/after flows belong in `arc-diagram`; arbitrary numeric charts belong in `arc-chart`.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Pick view, layout, and focal file.** `--view both` (default) draws proportional file `+`/`-` bars above code hunks; `summary` shows bars only; `hunks` shows code only. Choose `--layout unified` or `split`, `--focal <path>` to accent the key file, and `--max-lines <n>` for long files. Completion: view, layout, theme, and mode (`light`, `dark`, `auto`, `both`) are chosen.
2. **Capture real diff input.** Save or pipe exact `git diff`, `git show`, or `git diff --numstat` output without editing counts or hunk headers by hand. Completion: a `.diff` file or stdin stream holds the real diff.
3. **Render it.** Run `npm install` in `<skill-dir>` if `node_modules` is missing. Then:

   ```sh
   node <skill-dir>/src/cli.ts render <change.diff> --out-dir <dir> --theme arc --mode dark
   git diff main..HEAD | node <skill-dir>/src/cli.ts render - --name pr --out-dir <dir>
   node <skill-dir>/src/cli.ts embed <page.html> <change.diff> [...]  # into <!-- diff:change -->
   ```

   Optional flags: `--dots`, `--framed`, `--eyebrow <text>`, `--no-legend`. Take `.html` or `embed` for `arc-html-response` pages; take `.svg` or `.png` for READMEs, PRs, or slides. Completion: command exits 0 and writes every requested file.
4. **Inspect the PNG.** Read the PNG (not raw SVG) to confirm `+`/`-` bar scale, inline highlights, contrast, and zero clipping. Completion: PNG visually checked.

## Rules

- **Change the diff source, never the output.** Re-run `render` or `embed` after updating the input.
- **Keep real counts.** Never fabricate `+`/`-` counts or silently drop lines; use `--max-lines` when capping height.
- **On a server,** import `src/index.ts`: `renderFragment`, `renderPage`, `renderSvg`, and `diffCss` touch no files.
- **Keep the code** on `effect`, `effect/cli`, `effect/ui`, and `@effect/platform-node`, in `.ts` files. A test must read every `+`/`-` bar width back from the drawing.
