# Flowchart specification

## What is drawn

- Directions `TB`, `TD`, `BT`, `LR` and `RL`, up to 40 nodes, and subgraphs up to two levels deep.
- Shapes: `[rect]`, `(round)`, `([stadium])`, `{diamond}`, `((circle))`, `(((double circle)))`, `[(cylinder)]`, `[[subroutine]]` and `{{hexagon}}`.
- Links `-->`, `---`, `-.->`, `==>`, `--o`, `--x`, their two-headed forms, and `~~~`, which spaces nodes and is not drawn.
- `click` links and tooltips, `accTitle:` and `accDescr:`.

The first line of a label is the name. Lines after a `<br/>` become a small mono sublabel, except in a diamond, where every line is part of the question.

A decision's main exit runs straight on, and a dead-end branch sits beside the diamond. The main exit is the focal edge, else the one that leads to something focal, else the one with the longest chain after it. To straighten another path, mark its edge focal.

## Annotations

`title`, `eyebrow`, `theme`, `mode`, `dots` and `legend` work as in a sequence diagram. Flowcharts add:

```mermaid
flowchart LR
  %% @arc node API role=input tag=api sub="Billing service"
  %% @arc focal-node: Validate
  %% @arc focal-edge: Validate->Store
  API([Public API]) --> Validate{Valid?}
  Validate -->|yes| Store[(Events DB)]
```

- Roles are those in [themes.md](themes.md). A cylinder is a `store` tagged `DB` by default, and any other shape a plain `backend`. A tag that only repeats the node's name (in any case) is left off, so `tag=cache` on `Cache` adds nothing.
- `%% @arc pos <id> <x> <y>` and `%% @arc pad <id> <top> <right> <bottom> <left>` hold what the user placed or resized by hand in arc-diagram-web, in states and entities too. Keep these lines when you edit.
- `%% @arc legend "Dotted link"="Async", "Subroutine"="Queue"` puts the diagram's own words in the legend, and `"Step"=""` leaves an item out. Use the names the legend shows without it: "Start / end", "Step", "Decision", "Data store", "Subroutine", "Preparation", "Focal step", "Flow", "Dotted link", "Thick link", "Focal path". A comparison adds "Added", "Changed", "Moved", "Removed", "Unchanged", "Optional" and "External" when used. A name that isn't there is listed under `warnings`, with the ones that are. Every type with a legend takes this comment.
- **Main path:** accent the whole main request path, its entry-to-end nodes and every edge along it, with `focal-node` and `focal-edge`; leave side branches plain. Focal nodes and edges past four of each are dropped, and listed under `warnings` in the `--json` report.

## Before and after

To show a change, draw both states as two top-level subgraphs and name them:

```mermaid
flowchart TB
  %% @arc compare: before->after
  %% @arc match: LikeQuery=IndexQuery
  subgraph before [Before · search in SQL]
    OldShop([Shop page]) --> LikeQuery[LIKE query]
  end
  subgraph after [After · search index]
    Shop([Shop page]) --> IndexQuery[Index query]
    IndexQuery --> Index[(Search index)]
  end
```

- Parts with the same name are pairs. `match` pairs a part that was renamed or replaced, before then after.
- Pairs line up. With `TB` the sides are beside each other when that fits a page (696px), and otherwise one above the other, as they always are with `LR`. Short names, sublabels and line labels keep them beside each other.
- What was added, changed, replaced, moved to another group or removed is marked, in the legend too: a new part is filled solid in the accent, a changed or moved part is outlined with an accent dash (long dash for changed, short for moved), and a removed or replaced one is dashed in the muted tone. A different sublabel, tag or shape counts as a change, so write what didn't change the same way on both sides. Nodes with optional or external roles get their own legend entries.
- The accent marks the changes, so leave out focal hints.
- Each side can hold one level of subgraphs. Every node has to be in one of the two, with no line between them, or an ordinary flowchart is drawn and `warnings` says why.

[examples/product-search.mmd](../examples/product-search.mmd) is a full one.

## What falls back to Mermaid

The CLI prints the reason, and `--json` has it as `fallbackReason`.

- The source sets its own styles with `style`, `classDef`, `class` or `linkStyle`. `--engine curated` draws it without them, and `--json` lists what it dropped.
- Any other shape, a markdown label, an edge to a subgraph, or a subgraph with its own `direction`.
- More than 40 nodes or a third level of subgraphs. Split the chart instead.
- Rarely, a layout that can't be drawn cleanly, such as a label with no room beside its line.
