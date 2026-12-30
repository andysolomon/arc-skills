# The plan look

Read this before writing a page. It holds the two themes, the vocabulary and the rules. The templates already follow it. This file says what each part means, so you can build a part they lack.

A page names its theme on the first line of its token block (`/* theme: arc. … */`). The layouts and parts are the same in both.

| Theme | Use it | Looks like | Schemes | Fonts |
|---|---|---|---|---|
| `arc` | always, unless the user asks for paper | black page, thin rounded boxes, one pink accent, green for done | the reader's setting, dark or light, on every layout; slides also have a switch | Geist where installed, then system fonts; no `<link>` |
| `paper` | the user asks for the paper, cream or printed look | cream paper, square ink boxes, one hard shadow, one red mark | sheet and board light only; slides light and dark, with a switch | Inter Tight, Inter and JetBrains Mono, by `<link>` |

## Arc

[themes/arc.css](themes/arc.css) holds it. The values are `arc-design`'s `tokens.css`, each written once as `light-dark(light, dark)` so the slides' switch can swap them.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#fbfaf7` | `#000` | the page |
| `--fg` | `#141416` | `#fff` | text |
| `--dim` | `#5d5d66` | `#a1a1aa` | kickers, sub lines, a phase that hasn't started, strike lines |
| `--line` | `#e4e2dc` | `#27272a` | box frames, dividers, progress rail |
| `--surface` | `#ffffff` | `#0e0e11` | boxes, the terminal |
| `--hi` | `#d1006b` | `#ff2e93` | the accent: the headline's `<em>`, `Now`, the lifted box |
| `--ok` | `#127f45` | `#3ddc84` | done: the `Done` kicker, plan progress, ticks |
| `--bad` | `#c62f34` | `#ff5a5f` | a risk: its frame and its value |

All text passes 4.5:1 where it sits, the lifted box's 6% pink tint included (lowest: `--ok` at 4.56 in light).

The part classes keep the names they had in `paper`, through aliases at the end of the token block: `--red` and `.val.red` are the accent (a risk box turns its value to `--bad`), `--blue` and `.val.blue` are done, and `--ink`, `--grey` and `--rule` are `--fg`, `--dim` and `--line`. CSS you add for a part the kit lacks uses the Arc names.

- **The lifted box** (`.box.lift`) has a pink frame and a faint pink fill, not a shadow.
- **A later box** (`.box.ghost`) has a dashed frame, no fill and dim text.
- **Corners** are 12px on boxes. The theme's rules set every radius; the lint fails one you add.
- **Kickers and the chip** are Geist Mono at 12px, in sentence case. The chip is an outlined pill.
- **Headlines** are Geist 700 with tight tracking. The closing line (`.cap`) is dim, with its key words in full-strength text.
- **The terminal** has no colours: commands are bold, comments dim.

## Paper

[themes/paper.css](themes/paper.css) holds it. Everything from here to [State vocabulary](#state-vocabulary) is about `paper`.

### Where it comes from

The look is measured from the slides of a 12-minute screen film, "Effect – TypeScript Effect System (Full Tutorial)" (https://youtu.be/k4zqWoPYOf8, 724 s, 1920×1080). The film was sampled at one frame every 12 seconds (60 frames), plus six full-size stills. Two colours were sampled from pixels: paper `#F6F5F0` and label grey `#6C6863`. The others are matched by eye. Take the vocabulary and the tokens. Never copy the film's wording, its figures or its "FULL STACK" mark.

### What it looks like

Cream paper with a thin vertical margin rule on the left. A black chip with wide white capitals sits top right or top left and carries the project name. Square boxes with a 1.5px ink frame hold one fact each: a tiny spaced-capitals kicker ending in `→`, a value in mono, and a grey sans line under it. One box per view stands out with a hard offset shadow (6px, no blur). A done box is filled a shade darker, and a box that hasn't started yet is drawn in ghost grey. Things that were dropped are struck through in red. Commands sit in a near-black terminal block with three dots and a file name. A bold sentence closes a section, with its key words inverted (white on an ink box). A thick ink bar on a light rail shows how far the plan has got. Red is rare: one word, one number, one line.

### Tokens

The sheet and board use this `:root` block as it is; slides use the `light-dark()` version under [Slides](#slides-dark-mode-and-the-second-accent). `scripts/lint.ts` compares each value with the theme file.

| Token | Value | Use |
|---|---|---|
| `--paper` | `#F6F5F0` | every background (measured) |
| `--ink` | `#121211` | text, frames, chip, inverted words, progress |
| `--grey` | `#6C6863` | kickers, sub lines (measured, 5.0:1 on paper) |
| `--ghost` | `#A9A59D` | a phase that hasn't started; never the only signal |
| `--rule` | `#DCD9D1` | margin rule, row dividers, progress rail, dot grid |
| `--fill` | `#ECEAE3` | a done box |
| `--red` | `#E5402F` | large text and marks: strike lines, the shadowed box's value, a risk frame |
| `--red-ink` | `#B8301F` | small red text, such as the `Now` label (5.1:1) |
| `--term` `--term-fg` `--term-dim` `--term-key` `--term-str` | `#161614` `#ECEAE3` `#8C887F` `#7AA9F7` `#E5402F` | the terminal block |
| `--display` | Inter Tight 900, then Helvetica Neue, Arial | headlines, chip, the closing sentence |
| `--sans` | Inter, then Helvetica Neue, Arial | body, kickers, sub lines |
| `--mono` | JetBrains Mono, then ui-monospace, Menlo | values, phase names, numbers, code |
| `--shadow` | `6px 6px 0 var(--ink)` | the one box per view that stands out |

`--red` on paper is 3.9:1, so it marks large text (18px and up) and lines only. Small red text uses `--red-ink`.

### Slides: dark mode and the second accent

The slides layout ([slides.html](slides.html)) is the one place the look has a dark scheme and a second colour. The film is light only, so the dark values are derived: the paper goes near-black, the ink goes to the film's light paper, and the reds lift so small text still passes. The second accent is the film's own terminal keyword blue (`#7AA9F7`, the `--term-key` token), darkened for light paper.

Each colour is written once as `light-dark(light, dark)`. The page follows the reader's setting, and a checkbox (`#flip`) swaps it:

```css
:root{color-scheme:light dark; --paper:light-dark(#F6F5F0,#141412); ...}
:root:has(#flip:checked){color-scheme:dark}
@media (prefers-color-scheme:dark){:root:has(#flip:checked){color-scheme:light}}
```

| Token | Light | Dark | Contrast |
|---|---|---|---|
| `--paper` | `#F6F5F0` | `#141412` | |
| `--ink` | `#121211` | `#ECEAE3` | 15.3:1 dark |
| `--grey` | `#6C6863` | `#9A968E` | 6.3:1 dark |
| `--ghost` | `#A9A59D` | `#5E5B55` | never the only signal |
| `--rule` | `#DCD9D1` | `#2E2D29` | |
| `--fill` | `#ECEAE3` | `#22211E` | |
| `--red` | `#E5402F` | `#EF5A48` | 5.5:1 dark |
| `--red-ink` | `#B8301F` | `#F2705F` | 6.4:1 dark |
| `--blue` | `#2B5FD3` | `#7AA9F7` | 5.2:1 light, 7.8:1 dark, 4.7:1 or more on `--fill` |
| `--term` | `#161614` | `#0B0B0A` | the block keeps a 1px `--rule` frame in dark |

`--term-fg`, `--term-dim`, `--term-key`, `--term-str` and `--shadow` are the same in both. In dark the shadow is drawn in light ink, so the shadowed box still stands out.

**Blue says done.** It marks the `Done` kicker (`.kick.done`), the plan progress bar, done ticks, the legs under done phases, and a proven value (`.val.blue`). Red still says now, risk and dropped. Ink marks the deck's own place: the foot bar under each slide and the pager. One red story and one blue story per slide. Amber (`#8F5700` / `#F0B54A`) and teal (`#0F766E` / `#4FC7B5`) also pass contrast and were tried; amber reads too close to red on light paper.

**The switch.** A square, half ink and half paper, with a `Dark` or `Light` kicker under it, sits on the right with the pager. Switching turns every colour over 0.6s while a 3px red line sweeps down the screen (it also sweeps once when the page opens). Both are motion and sit inside `prefers-reduced-motion: no-preference`.

**Slides move as they scroll.** Each slide fills the screen, and the page scrolls freely; the pager squares jump to a slide. Never add scroll snapping: tried on 2026-12-05, `mandatory` pulled a 450px trackpad scroll (62% of a slide) back to where it started, and `proximity` did the same, so the page fought the reader. Every part finishes by the time its slide is about 85% on screen, so a deck resting between two slides still reads. Each slide is a scroll timeline (`view-timeline-name: --slide`). As a slide comes in, its `.enter` parts rise in turn, the shadowed box lands (it moves up and left 6px as its shadow grows), the progress bars and the rail grow, the phase legs drop, and the red strike lines draw across. As it leaves, it fades up. The pager square for the slide that fills most of the screen fills, through named timelines (`--s1` to `--s8`, listed in `timeline-scope` on `body`). Browsers without `animation-timeline` (Firefox, older Safari) get the one-time entrance instead, and every slide still reads.

### The same look on other pages

`arc-html-response` has this look as its `paper` theme (`arc-html-response/themes/paper.css`): the slide tokens above, value for value, mapped onto that skill's component kit, so a write-up next to a plan page reads as one family. When you change a token in `themes/paper.css`, change it there too; `arc-html-response/tests/test-themes.ts` fails when they differ.

### Fonts

The look depends on three web fonts, loaded with this exact block in `<head>` (the lint checks it):

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@700;800;900&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap">
```

Postplan (`postplan@0.0.6`) and Miniplan both accept it at check and serve pages with `style-src 'unsafe-inline' https:` and `font-src https: data:`, so the fonts load (verified on both hosts on 2026-12-04, by the headers and by rendering the live pages on a machine without the fonts installed). `arc-html-response`'s static contract (Postplan 0.0.4) bans `<link>` except for a theme's own font links, which is how its `paper` theme loads these same fonts. A reader whose browser blocks Google Fonts sees the fallbacks: the layout holds, but the headline loses its weight.

## State vocabulary

This and the rules below hold in both themes.

A plan's phases and tasks take exactly one of four states. The state is always shown in words (a kicker) as well as in the drawing.

| State | Box | Kicker | Means |
|---|---|---|---|
| done | `.box.fill` | `Done` (`.kick.done`) | finished, with evidence when you have it |
| now | `.box.lift` (Arc: pink frame; paper: the shadow) | `Now →` (`.kick.now`) | the one phase under way; there is only one |
| next | `.box` | `Next` | can start when `now` ends |
| later | `.box.ghost` | `Later` | everything after `next` |

Other marks:

- **Out of scope:** a `.struck` line (grey mono, struck through) inside a plain box or in a list.
- **Risk or blocker:** `.box.alert` (red frame in both themes), the value in `.val.red`.
- **Decision or fact:** a plain `.box`, kicker, mono value, grey sub line.
- **Command or file:** the `.term` block, keywords in `.k`, strings in `.s`, comments in `.d`.
- **Count:** a `.big-num` with its denominator in `<small>`, or `.ticks` (one bar per task, `.off` for not done).
- **Closing line:** `.cap` with the key words in `<b>`, which makes them stand out.
- **Progress:** `.track` with the done share as the inner span's width.

## Rules

- **Schemes.** Arc follows the reader on every layout, through its tokens: write no `prefers-color-scheme` colours of your own. A paper sheet or board is light only (`color-scheme: light`): it is a printed object. Only slides have the switch.
- **One accent story per view:** the `now` label and the lifted box, plus at most one risk frame. No accent as decoration. What is done is the second story: green in Arc, blue on paper slides.
- **One lifted box per view.** It marks `now` in a phase list, or the single fact a section is about.
- **Flat colour.** No gradient, glow, blur, icon set or emoji. Paper has square corners, and its dot grid (`.dots`) is the only texture; Arc has none.
- **Mono for what a machine names**, such as phases, values, numbers and commands. Sans for sentences.
- **Headlines** are sized as a heading on the sheet and as the one big word on the board. On paper they are Inter Tight 900 with tight tracking (−0.05em).
- **Motion:** on the sheet and board, entrances only (`.enter`, staggered) and the progress bar growing. On slides, the scroll-driven parts and the switch above. All of it sits inside `prefers-reduced-motion: no-preference`. A screenshot shows the settled page, so the resting frame must carry the whole plan.
- **Phone:** one column under 720px, a 16px gutter, no sideways scroll. Phase and task rows put their state under the title. Slides grow taller than the screen when they need to, and the rail and pager hide.
