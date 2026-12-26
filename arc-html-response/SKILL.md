---
name: arc-html-response
description: Answers with an HTML page.
disable-model-invocation: true
---

# HTML response

Start from [template.html](template.html). For a block from the component kit, run `node <skill-dir>/scripts/component.ts <name>` (or `--list`); it prints just that block's CSS and markup, so don't read [components.html](components.html) whole. `node <skill-dir>/scripts/chart.mjs --help` draws charts from real numbers. Run the scripts below; don't read their source. The `component.ts` and `figure.ts` tools are TypeScript on Effect and Effect UI: if the skill's `node_modules` folder is missing, run `npm install` inside `<skill-dir>` once.

A page with a diagram or figure is done when this one command passes (it renders the Mermaid with `arc-diagram`, embeds it in the page slot, runs every check and writes one combined 728 + 390 dark screenshot to `<page dir>/shots/sheet.png`):

```sh
node <skill-dir>/scripts/figure.ts <page.html> --diagram <source.mmd>   # leave out --diagram for a hand-drawn figure
```

Other pages are done when both of these pass:

```sh
bash <skill-dir>/scripts/lint.sh <page>              # --scripted for a page with a script
node <skill-dir>/scripts/check-layout.mjs <page>     # --shots <dir> to look at it
```

Show the page, and reply in a line or two: the main point, the link, and what you didn't verify.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Cases

- **Show it in T3 Code:** `html_render` a copy without the template's `/* standalone */` block.
- **Publish it** when the user will keep or share it, unless they said not to: `cd ~ && npx -y postplan@0.0.6 upload <page> --new --description "<one sentence>" --json` (`--draft <id>` in place of `--new` to update). It is published only when the receipt says `"ok": true`. Anyone with the link can read it.
- **A report of finished work** ends with the kit's `packet`: revision, changes, commands run, one line per check marked `PASS`, `FAIL` or `NOT_RUN`, worst first, and what is open. A check nobody ran is `NOT_RUN`.
- **It must remember or share something** (a vote, a shared checklist, live numbers): an app, not a page. [lakebed.md](lakebed.md).
- **The user must choose:** [decisions.md](decisions.md).
- **A diagram with forks, or a type the kit lacks:** [diagrams.md](diagrams.md).
- **A click CSS can't do:** [scripted.md](scripted.md).
- **Another look:** [themes.md](themes.md). **Art or a cover:** [illustrations.md](illustrations.md). **A product's UI:** [stills.md](stills.md).
- **A plan page, board or deck:** `arc-plan-design`.
