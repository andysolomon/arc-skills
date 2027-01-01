# Built-in themes

Defined in [`src/themes.ts`](../src/themes.ts).

## Available themes

| Slug | Default mode | Light and dark accent | Use when |
|---|---|---|---|
| `arc` | `dark` | Magenta `#d1006b`, `#ff2e93` | Matching Arc Design pages, T3 Code dark threads, or Postplan |
| `chalk` | `light` | Teal `#0f766e`, `#2dd4bf` | Writing general documentation or technical articles |
| `amber` | `dark` | Amber `#9a5200`, `#f5a524` | Building dark-mode documentation or slide decks |
| `cobalt` | `light` | Cobalt `#2553c4`, `#6b9eff` | Documenting protocols, specifications, or deployments |
| `ink` | `light` | Black, white | Printing to PDF or grayscale paper |

## Semantic actor treatments

Roles (`focal`, `backend`, `store`, `external`, `input`, `optional`, `security`) map to fill, stroke and default badge tokens in [`src/themes.ts`](../src/themes.ts). Entity and class cards stroke by role (`muted` by default) under a tinted header (`accentTint` when focal).

## Color modes

- `--mode auto`: light colors with dark `@media` CSS in SVG and HTML.
- `--mode both`: writes `<name>-light.*` and `<name>-dark.*`.

## Contrast contract

Every text color reaches 4.5:1 against its surface in both modes, enforced by `cli.ts check-contrast`.

## Typography

HTML titles use Newsreader; names and notes use Geist; tags, legends and mono labels use Geist Mono (minimum 9.5 px). Fonts live in `assets/fonts` under OFL.

- `--fonts embed` (default): bundles fonts (~45 KB) inside SVG and HTML.
- `--fonts system`: uses system fonts.
- `--fonts web`: system fonts in SVG, Google Fonts link in HTML.

PNGs always rasterize with bundled Latin fonts; non-Latin scripts fall back to system fonts. draw.io uses Geist or Helvetica.
