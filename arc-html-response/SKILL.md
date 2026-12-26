---
name: arc-html-response
description: Answers with an HTML page.
disable-model-invocation: true
---

# HTML response

**Words only, just for the user?** Write Markdown, not HTML: `# ` and the title first, no secrets or absolute local paths. `miniplan publish <file>.md` makes the page and prints its address, which opens on the user's own devices only. Edit and run it again to update. Then reply as below; the rest doesn't apply. For other people, Postplan, inline or a figure, or if `miniplan` is missing or fails, make an HTML page.

**An HTML page from a long thread?** Hand it to one Sonnet subagent and wait for it. It can't see the thread, so its brief carries this file's path, every fact and correction, what to leave out, and that it writes the page itself. Check its page against the brief, labels and units too. If the page will wait over an hour, save the brief to a file and write it from a new thread.

Start from [template.html](template.html). Figures and blocks are in [components.html](components.html): search it for `component: <name>`. `node <skill-dir>/scripts/chart.mjs --help` draws charts from real numbers. A page is done when both of these pass:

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
