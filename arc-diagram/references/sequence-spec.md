# Sequence diagram specification

## Supported Mermaid syntax

- `participant` and `actor`, with `as` aliases, `<br/>` sublabels, and types such as `@{ "type": "database" }`.
- `box <Label> ... end` groups and `autonumber`.
- Message arrows:
  - `->>` is a solid call, in the `link` color when its label names an HTTP method, `gRPC` or a `/path`.
  - `-->>` is a dashed return.
  - `-)` and `--)` are asynchronous: dashed, with an open arrowhead.
  - `-x` and `--x` end in a cross, `<<->>` and `<<-->>` have two heads, and `->` and `-->` have none.
- Self-messages such as `A->>A: Render MDX`.
- Activation bars from `activate` and `deactivate`, or `+` and `-` after an arrow.
- `alt`, `opt`, `loop`, `par`, `critical`, `break` and `rect`, up to two levels deep.
- `Note over`, `Note left of` and `Note right of`, `accTitle:` and `accDescr:`.

## Optional `%% @arc` annotations

Hints are Mermaid comments, which other renderers ignore:

```mermaid
sequenceDiagram
  %% @arc title: Signed webhook delivery with deduplication
  %% @arc eyebrow: Sequence · Webhooks
  %% @arc theme: arc
  %% @arc mode: dark
  %% @arc dots: true
  %% @arc legend: true
  %% @arc actor Producer role=input tag=APP sub="Billing service"
  %% @arc actor Dispatcher role=focal tag=CORE sub="Webhook worker"
  %% @arc focal-message: 5
  %% @arc link-message: 1
```

Command line flags (`--theme`, `--mode`, `--title`, `--eyebrow`, `--dots`, `--no-legend`) override matching `%% @arc` comments.

## Layout and accent limits

- Without a `focal-message`, one success return (`200`, `201`, `OK` or `SUCCESS`) outside an `else` is accented.
- Keep to six lifelines and twelve messages. Split larger flows into an overview and a detail diagram.

## Automatic Mermaid fallback

The pipeline falls back to themed `mermaid.render()` when:

- The input is a Mermaid type with no curated renderer, such as `classDiagram`, `gitGraph`, or `gantt`.
- A sequence diagram uses `create` or `destroy`, or a third level of fragments.
- The caller passes `--engine mermaid`.

The specs of the other curated types list their own cases. A fallback still writes all four formats in the theme's colors.
