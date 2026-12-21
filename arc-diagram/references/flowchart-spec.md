# Flowchart specification

`flowchart` and `graph` sources are drawn by the curated renderer: right-angled edges, a straight main path, labels beside their line.

## What is drawn

- Directions `TB`, `TD`, `BT`, `LR` and `RL`, up to 40 nodes, and subgraphs up to two levels deep.
- Shapes: `[rect]`, `(round)`, `([stadium])`, `{diamond}`, `((circle))`, `(((double circle)))`, `[(cylinder)]`, `[[subroutine]]` and `{{hexagon}}`.
- Links `-->`, `---`, `-.->`, `==>`, `--o`, `--x`, their two-headed forms, and `~~~`, which spaces nodes and is not drawn. A longer link such as `---->` is drawn like a short one.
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

- Roles are those in [themes.md](themes.md). A cylinder is a `store` with a `DB` tag, and every other shape is a `backend` with none, unless you say otherwise.
- At most two focal nodes and two focal edges are drawn. Extra ones are dropped, and listed under `warnings` in the `--json` report.
- The legend names each kind of shape when a chart uses two or more.

## What falls back to Mermaid

The CLI prints the reason, and `--json` has it as `fallbackReason`.

- The source sets its own styles with `style`, `classDef`, `class` or `linkStyle`. `--engine curated` draws it without them, and `--json` lists what it dropped.
- Any other shape, a markdown label, an edge to a subgraph, or a subgraph with its own `direction`.
- More than 40 nodes or a third level of subgraphs. Split the chart instead.
- Rarely, a layout that can't be drawn cleanly, such as a label with no room beside its line.
