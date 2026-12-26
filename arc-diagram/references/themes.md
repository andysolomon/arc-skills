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

| Role | Fill | Stroke | Default badge |
|---|---|---|---|
| `focal` | `accentTint` | `accent` | `CORE` |
| `backend` | `backendFill` | `ink` | `SVC` |
| `store` | `ink @ 0.05` | `muted` | `DATA` or `DB` |
| `external` | `ink @ 0.03` | `ink @ 0.34` | `EXT` |
| `input` | `muted @ 0.10` | `soft` | `APP` |
| `optional` | `ink @ 0.02` | `ink @ 0.26` dashed `4,3` | `ASY` |
| `security` | `accent @ 0.05` | `accent @ 0.55` dashed `4,4` | `AUTH` |

An entity's or class's card is stroked by role, `muted` by default, under a header tinted `ink @ 0.05`, or `accentTint` when focal.

## Color modes

| Flag | Behavior |
|---|---|
| `--mode auto` | Writes light colors, and CSS in the SVG and HTML that switches them to dark with the reader's system. |
| `--mode both` | Writes `<name>-light.*` and `<name>-dark.*`, such as for a GitHub `<picture>`. |

## Contrast contract

Every text color must reach 4.5:1 against what it sits on, in light and dark: the paper, a focal tint, a flowchart's start and end tint, and an entity's card and header.

## Typography

Titles of HTML pages are in Newsreader, names and notes in Geist, and tags, sublabels, fields and labels in Geist Mono. Tags, sublabels, legends, fields and cluster titles are set at 10.5 px or more so they hold up in a 728 px page column; the smallest text is the 9.5 px uppercase mono edge label. The fonts are bundled in `assets/fonts` under the SIL Open Font License. Empty dark-mode rules and unused arrowhead markers are left out of the SVG.

| Flag | SVG, drawio.svg and HTML |
|---|---|
| `--fonts embed` (default) | The fonts inside the file, about 45 KB |
| `--fonts system` | The reader's own fonts |
| `--fonts web` | The reader's own in SVG, and a Google Fonts link in HTML |

A PNG is always drawn in the bundled fonts. They hold Latin letters, so other scripts use the reader's own, as does an SVG on a site that blocks its fonts, such as GitHub. The draw.io editor needs Geist installed, or uses Helvetica.
