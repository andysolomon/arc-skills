---
name: arc-html-response
description: Answers with an HTML page instead of terminal prose. Use when a reply explains, compares, plans, reviews, recommends or reports finished work, or has structure (steps, options, numbers, a flow), and when the user asks for a page, write-up, report, chart or diagram. Covers static pages for T3 Code and Postplan, a scripted rung for a click CSS can't handle (a strict Back-and-Next walk, a sortable table), choices asked through the harness's question dialog, and requests that need shared state (a vote, a shared checklist, live numbers), which it routes to a Lakebed app. Skip for one-liners, yes/no answers, commands to copy, and clarifying questions.
---

# HTML response

Start from [template.html](template.html). Figures and blocks are in [components.html](components.html): search it for `component: <name>`. `node <skill-dir>/scripts/chart.mjs --help` draws charts from real numbers. A page is done when both of these pass:

```sh
bash <skill-dir>/scripts/lint.sh <page>              # --scripted for a page with a script
node <skill-dir>/scripts/check-layout.mjs <page>     # --shots <dir> to look at it
```

Show the page, and reply in a line or two: the main point, the link, and what you didn't verify.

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
