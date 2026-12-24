# State diagram specification

`stateDiagram-v2` sources are drawn curated, laid out as [flowcharts](flowchart-spec.md) are.

## What is drawn

- Directions `TB`, `BT`, `LR` and `RL`, and up to 40 states, counting `[*]` markers, bars and choices.
- `[*]`, `<<fork>>`, `<<join>>` and `<<choice>>`. Declare the last three above the first transition that uses them, or Mermaid takes them for plain states.
- Composite states up to two levels deep, and transitions to and from the composite itself.
- Parallel regions split by `--`, in source order.
- Notes beside their state. In an `LR` or `RL` diagram a left note goes above and a right one below.
- A transition back to an earlier state, dashed.
- An `LR` or `RL` diagram too wide to read, folded into rows, unless it has bands.
- `click` links, `accTitle:` and `accDescr:`.

A state's first description is its name, and any more become its sublabel. A choice's main exit runs straight on, as a decision's does, and never goes back.

## Annotations

Those of a [flowchart](flowchart-spec.md#annotations). In a `focal-edge`, `[*]` is the start or end marker:

```mermaid
stateDiagram-v2
  %% @arc focal-node: Paid
  %% @arc focal-edge: Paid->[*]
  [*] --> Paid
  Paid : Paid
  Paid : funds held
  Paid --> [*]
```

A `band` is a titled strip `above` or `below` the main row of an `LR` or `RL` diagram, for side paths such as waits:

```
%% @arc band above "Waiting on others": NeedsInfo, Escalated
%% @arc band below "Closed": Duplicate, Closed
```

A state that leads back out of its band is drawn dashed, as a side state. One the flow never leaves the band from is tinted, as an outcome. A `role` or focal accent of its own wins over either.

A band holds states, not composites. Any band or state left out is listed under `warnings`.

## What falls back to Mermaid

- Its own styles, as in a flowchart.
- A transition between a composite and a state inside it, or a composite with another `direction`.
- A state with notes on both sides and a transition to itself.
- More than 40 states or a third level of composites. Split the diagram instead.
- Rarely, a layout with no room for a label.
