# Curated themes

[`src/themes.ts`](../src/themes.ts) defines six curated themes with Effect Schema. [`src/contrast.ts`](../src/contrast.ts) checks every text token against WCAG 2.1 contrast thresholds when you run `node src/cli.ts check-contrast`.

The color roles and preset palettes come from the MIT-licensed `diagram-design` style guide by Cathryn Lavery at <https://github.com/cathrynlavery/diagram-design>, plus the `arc-postplan` tokens from `arc-design`.

## Available themes

| Slug | Default mode | Light paper / ink / accent | Dark paper / ink / accent | Use when |
|---|---|---|---|---|
| `editorial` | `light` | `#f5f5f5` / `#2d3142` / `#bf4520` | `#2d3142` / `#f5f5f5` / `#f08a59` | Writing general documentation or technical articles |
| `blueprint` | `light` | `#f4f7fb` / `#1a2744` / `#1b4f9c` | `#1b2436` / `#f4f7fb` / `#7eb3f0` | Documenting protocols, specifications, or deployments |
| `graphite` | `dark` | `#f3f1ec` / `#1c1b19` / `#a2572c` | `#1c1b19` / `#f3f1ec` / `#e89a5c` | Building dark-mode documentation or slide decks |
| `mono-print` | `light` | `#f7f7f4` / `#2b2b2b` / `#111111` | `#1c1c1c` / `#f2f2f0` / `#f0f0f0` | Printing to PDF or grayscale paper |
| `arc-postplan` | `dark` | `#fbfaf7` / `#141416` / `#d1006b` | `#000000` / `#ffffff` / `#ff2e93` | Matching Arc Design pages, T3 Code dark threads, or Postplan |
| `terminal` | `dark` | `#f5f4f2` / `#141414` / `#c83718` | `#141414` / `#f5f5f5` / `#ff5a36` | Documenting command line tools and developer utilities |

## Semantic actor treatments

Each actor role maps to a fill, stroke, and default badge from the active theme tokens.

| Role | Fill | Stroke | Default badge |
|---|---|---|---|
| `focal` | `accentTint` | `accent` | `CORE` |
| `backend` | `backendFill` | `ink` | `SVC` |
| `store` | `ink @ 0.05` | `muted` | `DATA` or `DB` |
| `external` | `ink @ 0.03` | `ink @ 0.34` | `EXT` |
| `input` | `muted @ 0.10` | `soft` | `APP` |
| `optional` | `ink @ 0.02` | `ink @ 0.26` dashed `4,3` | `ASY` |
| `security` | `accent @ 0.05` | `accent @ 0.55` dashed `4,4` | `AUTH` |

Use `focal` on at most two actors in one diagram.

## Color modes

| Flag | Behavior |
|---|---|
| `--mode light` | Writes concrete light colors on every SVG element, HTML page, drawio.svg, and PNG. |
| `--mode dark` | Writes concrete dark colors on every SVG element, HTML page, drawio.svg, and PNG. |
| `--mode auto` | Writes concrete light colors as static fallbacks and adds a `@media (prefers-color-scheme: dark)` style block inside SVG and HTML so browsers switch to the dark palette automatically. |
| `--mode both` | Writes both `<name>-light.*` and `<name>-dark.*` files in one run for GitHub `<picture>` embeds or dual slide decks. |

## Contrast contract

Every text token (`ink`, `muted`, `soft`, `accent`, `link`, and `ink` composited over `accentTint`) must reach a 4.5:1 contrast ratio against `paper` in both `light` and `dark` polarity. Run `npm run check:contrast` after editing any palette value.

## Typography

| Slot | Font stack | Token |
|---|---|---|
| HTML page title | Instrument Serif, then system serif | `--arc-serif` |
| Actor names and notes | Geist, then system sans | `--arc-sans` |
| Tags, sublabels, message labels, eyebrows, and legend heading | Geist Mono, then system mono | `--arc-mono` |

The default font mode is `system`, which makes zero network requests. Pass `--fonts web` to include the Google Fonts stylesheet in generated HTML files.
