# JSON and YAML specification

`json` and `yaml` (Mermaid 13) draw a document as cards: one per object or list, with a line from a row to the card its value opens. Statements and hints go between the keyword and the document.

## What is drawn

- `direction LR` (default), `RL`, `TB` or `BT`, and a frontmatter `title` as the top card's header.
- Up to 60 cards and 300 values. `items[1]@{ view: collapsed }` folds a part.
- A string that reads as a number, boolean or null in quotes, a `#ff8800` with its color, and YAML block text with its line breaks.
- A YAML anchor as `&name` at its value and `*name` where it is used, without a line between.
- `style <path>`, `classDef` and `class` with `fill`, `stroke`, `stroke-width`, `stroke-dasharray` and `color`. Text on a `fill` turns dark or light to stay readable.

## Annotations

A path is `a.b`, `items[0]`, `["a b"].c`, or `$` for the document. A `%%` line inside the document is an error.

- `%% @arc focal-node: <path>` accents up to two values and the way to them.
- `%% @arc node <path> tag=<text> role=store` adds a tag, or a role to a card.

```mermaid
json
%% @arc focal-node: items[0]
{ "id": "ord_1042", "items": [{ "sku": "BOOK-01" }, { "sku": "PEN-04" }] }
```

## What falls back to Mermaid

Larger documents, and other styles unless `--engine curated` drops them.
