# Tree view specification

`treeView` (`treeView-beta`) renders curated: indented rows, rounded connectors, vector icons, highlight bands and right-aligned annotations.

## What is drawn

- Up to 120 nodes, indented or box-drawn (`├──`, `└──`), bare or quoted, inline markdown (`` "`*name*`" ``) and leading Unicode emoji.
- Trailing `/` marks a directory; `:::highlight` highlights a row; `## text` adds an aligned note; `icon(name)` sets an icon and `icon()` hides it.
- Frontmatter or `%%{init}%%` `treeView` config: `showIcons`, `defaultIconPack`, `filenameIcons`, `extensionIcons`. Built-in glyphs cover `folder`, `file`, common file/tech icons and leading emoji; unknown packs draw a placeholder with a warning.

## Annotations

- `%% @arc focal-node: <path>` highlights a row; `%% @arc node <path> role=focal tag=<badge> sub="<note>"` adds a pill or note.
- `%% @arc legend "Highlighted"="<label>"` renames the highlight legend.

```mermaid
---
config:
  treeView:
    showIcons: true
    extensionIcons:
      .tsx: logos:react
---
treeView
  "src/"
    "App.tsx" :::highlight ## main component
    "index.ts" ## entry point
```

## What falls back to Mermaid

- Empty trees and trees with more than 120 nodes.
