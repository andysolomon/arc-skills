# Explainer cards (opt-in look)

This is the `explainer` theme in [themes.md](themes.md). Because it is a card format as well as a look, it keeps its own template and does not use `apply-theme.mjs`.

Read this only when the user asks for the explainer-card look, for "cards like the cognitive-biases carousel", or for a numbered series of concepts to post as images. In every other case a page keeps `arc-design`'s look. This file changes the look and nothing else: the Postplan contract, the figure plan, real data only, the motion rules and the 390px check all still apply.

The look comes from a 15-card carousel by @theprasad_ ([post](https://x.com/theprasad_/status/2127245986846130425)). Its numbers are measured from the 2160x2700 originals and written as CSS px on a 1080x1350 card. Take the layout and the tokens. Never copy its wording, its figures or its MemoirsLab mark.

## What it looks like

White paper with corner crop marks and a mono folio `[ 01 / 07 ]`. A rounded off-white figure panel fills the top 41%. Under it comes a ladder of text: a condensed serif headline with its number in blue, a grey sans kicker, a two-line serif lede, one-sentence sans lines, and one blue serif italic line. A tinted strip with a dashed top rule holds one action. Blue is the only colour, and everything is flat.

## Make it

1. **Start from [explainer-card.html](explainer-card.html)**, not from `template.html`. It holds the token block, the card and the phone layout. Keep its tokens as they are, as `arc-design` asks of its own.
2. **One card is one idea.** Its figure answers on its own, in the panel, as the hero of the figure plan. Use the same figure-plan comment and catalog as any page. Draw with the card's vocabulary: grey `--xc-mute` marks for everything, the past or what is ignored, `--xc-accent` for the part that matters, dashed accent outlines for what is hypothetical, 1 to 2px ink axes, and mono labels.
3. **Fill the ladder in order:** `N.` + headline, kicker, lede (one sentence, two lines at most), body (one sentence per `<p>`, four to eight of them), the italic accent line, then the strip. With more than about six body lines, use the two-column body (`.cols`).
4. **A series** is several cards on one page, one `<article class="card">` each, numbered in both the folio and the headline. It has no cover card. The kicker and the strip label stay the same phrase on every card.
5. **Images for posting:** screenshot each card at 1080x1350 with `deviceScaleFactor: 2` on a machine that has the three fonts installed (see Fonts). That gives 2160x2700, the source's size.

## Tokens

The template's `--xc-*` block, in short: paper `#ffffff`, panel `#f5f6f1`, rule `#dadad2`, ink `#141412`, body `#42433d`, dim `#72736c`, accent `#2d5be4`, tint `#f0f2fe`, mute `#b8b8b0`. Fonts: `--xc-serif` Instrument Serif, `--xc-sans` Inter, `--xc-mono` DM Mono. The `:root` block in [explainer-card.html](explainer-card.html) lists every token with a comment on where it goes.

Two greys are darker than the source so that small text passes `arc-design`'s 4.5:1 contrast rule: the folio is `#757670` (the source's `#979891` is 2.91:1) and the figure labels are `#6e6f69` (the source's `#7a7b76` is 3.93:1 on the panel). `--xc-mute` marks are 1.84:1, so a grey mark is never the only signal: label it, or pair it with a blue one.

## Fonts

Postplan blocks `@font-face`, so a published page shows Instrument Serif, Inter and DM Mono only to readers who have them installed. Everyone else gets the fallbacks in the stacks, and the condensed serif is the part that is lost. When the look matters (a post, a deck), ship the PNGs from step 5 and link the page. All three fonts are on Google Fonts under the SIL Open Font License.

## Light only

The card is a printed object, so it has no dark mode: `color-scheme: light`, and the tokens do not change under `prefers-color-scheme`. Preview it at 1080 and at 390 in light mode. At 390 the card drops its fixed 4:5 frame, and the strip and footer return to the normal flow.

## Don't

- No second accent, bold weights, icons, shadows, gradients or texture.
- No serif body text and no centred body text.
- No more than one figure on a card, and no figure outside the panel.
