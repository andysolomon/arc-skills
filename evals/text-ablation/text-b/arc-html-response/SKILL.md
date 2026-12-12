---
name: arc-html-response
description: Answers with an HTML page instead of terminal prose. Use when a reply explains, compares, plans, reviews, recommends or reports finished work, or has structure (steps, options, numbers, a flow), and when the user asks for a page, write-up, report, chart or diagram. Covers static pages for T3 Code and Postplan, a scripted rung for a click CSS can't handle (a strict Back-and-Next walk, a sortable table), choices asked through the harness's question dialog, and requests that need shared state (a vote, a shared checklist, live numbers), which it routes to a Lakebed app. Skip for one-liners, yes/no answers, commands to copy, and clarifying questions.
---

# HTML response

When a reply has shape (steps, a comparison, numbers, evidence), make it a small HTML page, show it, and keep the chat reply to a line or two. One or two sentences, a command to copy or a clarifying question stays in chat.

1. **Page or app.** A page keeps nothing. A vote, a shared checklist or live numbers is an app: [lakebed.md](lakebed.md).
2. **Find the one thing the reader must leave with.** It is the headline and the main figure. Cut what they won't act on.
3. **Write it** from [template.html](template.html), with blocks from [components.html](components.html) (search for `component: <name>`). `node scripts/chart.mjs --help` draws charts from real numbers.
4. **Check it:** `bash scripts/lint.sh <page>` and `node scripts/check-layout.mjs <page> --shots <dir>` must pass. Then look at the shots.
5. **Show it.** In T3 Code, `html_render` a copy without the template's `/* standalone */` block. Publish when the user will keep or share it, unless they said not to: `cd ~ && npx -y postplan@0.0.6 upload <page> --new --description "<one sentence>" --json`, and it is published only when the receipt says `"ok": true`. Anyone with the link can read it.
6. **Reply** in three sentences or fewer: the point, the link, and what you didn't verify.

## Judgment

- **A figure carries the argument.** Choose it by what the claim is about: size, change over time, share, order, cause. Write the takeaway on the figure. The resting state tells the whole answer. No figure for a list of facts.
- **Show what you don't know.** A value you don't have is written as unknown, never invented. A check nobody ran is `NOT_RUN`. A rate with a small denominator shows it. A number you worked out shows the arithmetic or says it is an estimate.
- **Nothing private, in plain words.** No secrets, private URLs or local paths. No jargon the reader hasn't used.
- **Put a choice as options with their trade-offs,** your pick first, and say why. To ask the user here, see [decisions.md](decisions.md).
- One accent, for the thing that matters. Motion only shows meaning.

## Read only for that case

[diagrams.md](diagrams.md): a diagram with forks, drawn by diagram-design. [scripted.md](scripted.md): a click CSS can't do. [themes.md](themes.md): the user asks for another look. [illustrations.md](illustrations.md): they ask for art. [stills.md](stills.md): the page shows a product UI. A plan page is `arc-plan-design`.
