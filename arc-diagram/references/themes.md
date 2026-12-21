# Built-in themes

[`src/themes.ts`](../src/themes.ts) defines five original themes with Effect Schema. [`src/contrast.ts`](../src/contrast.ts) checks every text token against WCAG 2.1 contrast thresholds when you run `node src/cli.ts check-contrast`.

## Available themes

| Slug | Default mode | Light paper / ink / accent | Dark paper / ink / accent | Use when |
|---|---|---|---|---|
| `arc` | `dark` | `#fbfaf7` / `#141416` / `#d1006b` | `#000000` / `#ffffff` / `#ff2e93` | Matching Arc Design pages, T3 Code dark threads, or Postplan |
| `chalk` | `light` | `#f6f7f5` / `#18201b` / `#0f766e` | `#111714` / `#eef2ef` / `#2dd4bf` | Writing general documentation or technical articles |
| `amber` | `dark` | `#f8f5ef` / `#231d16` / `#9a5200` | `#141210` / `#f5efe6` / `#f5a524` | Building dark-mode documentation or slide decks |
| `cobalt` | `light` | `#f5f7fa` / `#121c2d` / `#2553c4` | `#0d1320` / `#edf2fa` / `#6b9eff` | Documenting protocols, specifications, or deployments |
| `ink` | `light` | `#f9f9f7` / `#1a1a1a` / `#000000` | `#121212` / `#f4f4f4` / `#ffffff` | Printing to PDF or grayscale paper |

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

Every text token (`ink`, `muted`, `soft`, `accent`, `link`, and `ink` composited over `accentTint`) must reach a 4.5:1 contrast ratio against `paper` in both `light` and `dark` polarity, and so must `muted` on the tint behind a flowchart's start and end shapes. Run `npm run check:contrast` after editing any palette value.

## Typography

| Slot | Font stack | Token |
|---|---|---|
| HTML page title | Newsreader, then system serif | `--arc-serif` |
| Actor names and notes | Geist, then system sans | `--arc-sans` |
| Tags, sublabels, message labels, eyebrows, and legend heading | Geist Mono, then system mono | `--arc-mono` |

The default font mode is `system`, which makes zero network requests. Pass `--fonts web` to include the Google Fonts stylesheet in generated HTML files.
