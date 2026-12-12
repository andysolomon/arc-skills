# Themes

A theme changes how a page looks and nothing else. The Postplan contract, the figure plan, real data only, the motion rules, contrast and the 390px check hold under every theme, and every block in [components.html](components.html) works under every theme.

Read this only when the user names a theme or describes one ("the paper look", "cream paper", "light, with the red accent", "explainer cards"). A plan is not a reason to pick one: plans are `arc` too. Otherwise the page keeps the default theme and you don't read further.

## The themes

| Theme | Pick it when the user asks for | Looks like | Schemes | Start from |
|---|---|---|---|---|
| `arc` (default) | nothing in particular | `arc-design`'s look: black, one pink accent, Geist | dark first, light by the reader's setting | [template.html](template.html) |
| `paper` | the paper look, cream paper, a printed or editorial page | cream paper, ink frames with square corners, one hard shadow, red for the one story and blue for done, Inter Tight headlines | light first, dark by the reader's setting or by a switch on the page | [template.html](template.html), then `apply-theme.mjs paper` |
| `explainer` | the explainer-card look, a numbered series of concepts to post as images | white cards with crop marks, a condensed serif, one blue accent | light only | [explainer-card.html](explainer-card.html), by [explainer-cards.md](explainer-cards.md) |

`explainer` is a card format as well as a look, so it keeps its own file and template. The rest of this file is about themes that sit on the ordinary template, which today is `paper`.

## Put a theme on a page

1. Copy [template.html](template.html) as step 4 says, then, before writing any CSS of your own:

   ```sh
   node <skill-dir>/scripts/apply-theme.mjs paper <file.html>
   ```

   It swaps the template's token block for the theme's, adds the theme's rules at the end of the `<style>`, sets the `color-scheme` meta and adds the theme's font links after `<title>`. Copy components into the page as usual: they read the template's token names (`--bg`, `--fg`, `--hi`…), and the theme sets those.
2. Write the page by the steps. Don't change a theme token's value, and don't redefine the theme's rules; add page CSS after them only for parts the kit lacks, built from the theme's tokens.
3. Check it with `check-theme.mjs` instead of `arc-design`'s `check-tokens.mjs`, which compares against the default theme:

   ```sh
   bash <skill-dir>/scripts/lint.sh <file.html>
   node <skill-dir>/scripts/check-theme.mjs <file.html>
   ```
4. Preview it in both schemes it has: at 728 in its first scheme and at 390 in the other (`paper`: 728 light, 390 dark).

## Paper

`themes/paper.css` holds it. It is `arc-plan-design`'s `paper` theme ([look.md](../arc-plan-design/look.md) there), value for value: its slide tokens with the second accent, so a write-up and a plan page read as one family. `tests/test-themes.sh` fails if the two drift apart.

- **Accent.** `--hi` is `--red-ink`, so the kit's one accent story (the winning bar, the key box, its route) is red. The headline's `<em>` uses the brighter `--red`, which passes only on large text. Red stays rare: one story per view.
- **Status.** `PASS` and done are blue (`--ok` is `--blue`), `FAIL` is `--red-ink`, `WARN` is amber (`#8F5700` light, `#F0B54A` dark). Links are ink with an underline, not a colour.
- **Shape.** Square corners everywhere (the theme overrides every radius), 1.5px ink frames on figure boxes, and the hard 6px shadow on the key box of a flow or diagram. Use `.lift` for the one other box per view that stands out, `.cap` with `<b>` for a closing line whose key words invert, and `.struck` for something dropped.
- **Kicker** is the black chip with spaced capitals. Headlines are Inter Tight 900 with tight tracking, sized as headings.
- **Dark mode.** Every colour is `light-dark(light, dark)`, so the page follows the reader's setting. The optional switch turns it to the other scheme; put it first in `<main>`:

  ```html
  <label class="mode"><input type="checkbox" id="flip" aria-label="Swap light and dark"><span class="sw"></span><span class="kick"></span></label>
  ```

  Switching turns every colour over 0.6s while a red line sweeps down the screen, both inside `prefers-reduced-motion: no-preference`. The resting page needs no switch: a screenshot shows the reader's scheme.
- **Fonts.** Inter Tight, Inter and JetBrains Mono load from Google Fonts with the three `<link>`s the script adds. This is the one exception to the contract's no-`<link>` rule, and the lint allows exactly those three tags on a `paper` page. `postplan@0.0.6` serves pages with `style-src 'unsafe-inline' https:` and `font-src https: data:`, so the fonts load there (verified for `arc-plan-design` on 2026-12-04). Inline in T3 Code they may not; the fallback stacks (Helvetica Neue, Arial, Menlo) keep the layout.
- **Inline in T3.** Keep the `html,body` background the theme sets: the paper is the look, so it stays even after you delete the template's `/* standalone */` block.
- **No scroll-driven motion.** The slide animations in `arc-plan-design` stay there; the lint still fails `animation-timeline` on a page here.

## Add a theme

A theme is `themes/<name>.css` with the same parts as `paper.css`: a header with `/* color-scheme: … */` and any `/* link: … */` lines, then `/* ---- theme tokens ---- */` whose first line is `/* theme: <name>. … */` followed by one `:root` block that sets every template token, then `/* ---- theme rules ---- */` beginning `/* theme rules: <name> */`. Add a row to the table above, a section like Paper's, lint cases in `tests/test-themes.sh`, and, if it loads fonts, its links to `lint.sh`. Apply it to [components.html](components.html) and look at every block in both schemes before merging: a theme that breaks one block is not done.
