---
name: arc-plan-design
description: Designs a plan as an HTML page in one fixed look (cream paper, square ink boxes, mono labels, one red mark, Inter Tight headlines) and publishes it to Postplan or Miniplan. Three layouts from the same plan - a sheet, the full plan page with phases, tasks, decisions, risks and scope; a board, a one-screen status view; and slides, a deck that animates as it scrolls, with a light and dark switch and a blue second accent for what is done. Use when the user asks for an HTML plan, a plan page, a designed or styled plan, a plan status board, plan slides or a plan deck, or to put a plan on Postplan or Miniplan in this look, or when they invoke the skill by name. Not for other write-ups or reports (arc-html-response), for turning a plan into issues and a schedule (arc-plan-schedule), or for deciding what the plan should be (arc-planning-work).
---

# Plan design

Turn a plan into a page the user reads at a glance: where it stands, what is under way, what comes next, and what was left out. Every page has the same look, measured from a reference film, and one of three layouts.

`<skill-dir>` is this skill's folder.

## Steps

1. **Read the plan.** It can be a plan file (`plans/*.md`, `docs/<ID>-IMPLEMENTATION_PLAN.md` with its `progress.txt`), a PRD or issue, a Postplan page, or a plan written in this conversation. Pull out the phases in order, each phase's tasks, and which are done (checked boxes, merged PRs, the progress file), plus decisions, risks, out-of-scope items and the commands that check the result. Completion: every phase has exactly one state from [look.md](look.md) (`done`, `now`, `next`, `later`), with at most one `now`, and every number you will show comes from the plan or the repo.
2. **Pick the layout.**
   - **Sheet** ([sheet.html](sheet.html)), the default: the whole plan, for reading, review or sharing.
   - **Board** ([board.html](board.html)): a one-screen status view, for "where are we", a standup, or a plan that is under way. The lane holds at most six boxes: fold done phases into one box (`1–4 · done`) and later ones into `later ×N`.
   - **Slides** ([slides.html](slides.html)): a deck, one point per slide, for presenting the plan, a review or a demo, or when the user asks for slides, a deck or dark mode. It is the only layout with a dark scheme (it follows the reader and has a switch) and the second accent, blue, which marks what is done. It plays scroll-driven animations with no script. Its phase pipe folds like the board's lane.
   - **Two or three** when the user asks for the plan and its status, or the plan and a deck. They come from the same facts and must agree.

   Completion: the layout is named in one line of the reply.
3. **Read [look.md](look.md)** in full before writing. It holds the tokens, the font block, the state vocabulary and the rules. Completion: read.
4. **Write the page.** Copy the template to the scratchpad (`<scratchpad>/<plan-slug>/plan.html`, or the path the user names) and replace every `{{…}}`. Keep the `:root` block and the font `<link>` block exactly as they are. Delete the optional parts the plan has nothing for (each is marked `<!-- part: … -->`), and never fill a part with invented content. On slides, after deleting slides, renumber the ids (`s1`, `s2`, …), the `0N / total` labels, the foot widths (N / total) and the pager links; one shadowed box per slide. Write the figure plan comment after `<main>`: each claim and the part that shows it, with the phase list or the lane as the hero. Content rules:
   - The headline states where the plan stands, not its topic ("Nine phases, 47 tasks, all checked."), with one `<em>` word in red. The `<title>` is a name of two to four words.
   - Phase and task names are in mono and lower case as the plan writes them. Each sub line gives evidence (an issue, a PR, a count, a date) or what the phase needs.
   - Real data only. A value you don't have is written as unknown. Dates are absolute.
   - Plain words, short sentences, no em dashes.

   Completion: no `{{` is left, every phase and task shows its state in words, and every number traces to step 1.
5. **Check it.** Run `node <skill-dir>/scripts/lint.mjs <file.html>` and fix every `FAIL` and the figure-plan `WARN`. Then look at it: screenshot at 1280 and 390 wide, light mode, with reduced motion so the entrances are settled (T3 Code: `mcp__t3-code__html_preview` with `appearance: "light"`; otherwise headless Chromium with `--force-prefers-reduced-motion`). Fix overflow, clipped text and anything that scrolls sideways. For slides, also look at every slide at 1280×720 in light and in dark: scroll to each with `window.scrollTo({top: i * innerHeight, behavior: "instant"})` in Playwright, since a `#s3` link in a headless screenshot catches it mid-scroll. Completion: the lint exits 0, and every screenshot was read.
6. **Publish.** Check with the target's CLI first; it must print `Ready.`. Run the Postplan CLI from `~`.
   - **Postplan:**
     ```sh
     cd ~ && npx -y postplan@0.0.6 check <file.html>
     cd ~ && npx -y postplan@0.0.6 upload <file.html> --new --description "<one sentence>" --json
     cd ~ && npx -y postplan@0.0.6 upload <file.html> --draft <draftId> --json   # later edits
     ```
   - **Miniplan:** use the `miniplan` CLI (`miniplan check`, `miniplan upload <file> --new --json`; until it is on npm, `node <miniplan repo>/packages/cli/dist/main.js`). The Postplan CLI also works with `POSTPLAN_API_URL` and `POSTPLAN_API_KEY` set on each call. Never run `postplan auth` against Miniplan: it would replace the Postplan credentials.

   Publish to the target the user names; with none named, publish to Postplan. A page is published only when the receipt says `"ok": true`. Report its `url`. Completion: a receipt with `"ok": true` for each target.
7. **Reply.** At most three sentences: where the plan stands, the link or links, and anything unverified. Don't paste the plan back into chat. In T3 Code, `html_render` the page inline as well. Completion: the reply has the link and three sentences or fewer.

## How it differs from arc-html-response

This skill makes plan pages only, in its own look. It follows `arc-design`'s taste and motion rules, but takes a look exception (cream and red, light only except for slides, three web fonts), which `arc-design` lists. Its pages load Google Fonts through one `<link>` block. `postplan@0.0.6` and Miniplan accept it and serve `font-src https:`, but `arc-html-response`'s lint (the 0.0.4 contract) fails it. So check plan pages with this skill's `lint.mjs`, never with `arc-html-response/scripts/lint.sh` or `check-tokens.mjs`. A write-up that isn't a plan but should match this look is an `arc-html-response` page on its `paper` theme.

## Files

- [look.md](look.md): the tokens, fonts, state vocabulary and rules, and where they were measured.
- [sheet.html](sheet.html), [board.html](board.html), [slides.html](slides.html): the three templates, with every part marked.
- [examples/](examples/): four finished pages (this skill's own plan as a sheet, a board and slides, and a nine-phase finished plan), which are also the lint's test fixtures.
- `scripts/lint.mjs`: the look and the static page rules. `tests/test-lint.sh` tests it.

## Maintaining this skill

Run `bash <skill-dir>/tests/test-lint.sh` after any change to a template, an example, `look.md`'s tokens or the lint. A token change goes in `look.md`, the templates, every example and `TOKENS` (or `SLIDE_TOKENS`) in `lint.mjs` together.
