# Sequence diagram specification

`arc-diagram` parses standard Mermaid `sequenceDiagram` input with `mermaid.prepare()`, normalizes the parsed model into Effect Schema types, places every element on a 4px grid, and renders SVG and HTML through Effect UI (`effect/ui/html`).

## Supported Mermaid syntax

- Participant declarations using `participant` and `actor`, including `as` display aliases, `<br/>` sublabels, and Mermaid participant type metadata such as `@{ "type": "database" }`.
- Participant groups written with `box <Label> ... end`.
- Message numbering with `autonumber`.
- Standard Mermaid message arrows:
  - `->>` draws a solid line with a filled arrowhead. HTTP and API messages such as `GET`, `POST`, `PUT`, `DELETE`, `PATCH`, `gRPC`, or `/path` labels use the `link` color, and other sync calls use `muted`.
  - `-->>` draws a dashed line with a filled arrowhead for return messages.
  - `-)` and `--)` draw a dashed line with an open arrowhead for asynchronous messages.
  - `-x` and `--x` draw a cross terminator.
  - `<<->>` and `<<-->>` draw filled arrowheads at both ends.
  - `->` and `-->` draw lines without arrowheads.
- Self-messages such as `A->>A: Render MDX`, drawn as rectangular U-loops with the label placed to the right.
- Activation bars from `activate` and `deactivate` statements or `+` and `-` arrow shorthands, stacked horizontally for nested calls.
- Combined fragments for `alt`, `opt`, `loop`, `par`, `critical`, `break`, and `rect` up to two nesting levels deep.
- Notes using `Note over`, `Note left of`, and `Note right of`.
- Accessibility strings using `accTitle:` and `accDescr:`.

## Optional `%% @arc` annotations

Add visual hints as standard Mermaid comments so stock Mermaid renderers ignore them without error:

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

- Keep at most two focal actors and two focal messages per diagram.
- When no `%% @arc focal-message` comment is present, the normalizer highlights at most one primary success return (`200`, `201`, `OK`, or `SUCCESS`) outside an `else` branch.
- Keep sequence diagrams to at most five or six lifelines and twelve messages. Split larger flows into an overview diagram and a detail diagram.

## Automatic Mermaid fallback

The pipeline falls back to themed `mermaid.render()` in three cases:

- The input is a Mermaid type with no curated renderer, such as `stateDiagram-v2`, `erDiagram`, `classDiagram`, `gitGraph`, or `gantt`.
- A sequence diagram uses dynamic `create` or `destroy` participant lifecycles, or nests combined fragments more than two levels deep.
- The caller passes `--engine mermaid`.

Flowcharts have [cases of their own](flowchart-spec.md#what-falls-back-to-mermaid).

Fallback mode still writes `svg`, `drawio.svg`, `html`, and `png`, applies the active theme tokens, and embeds the original Mermaid source.

## Adding another curated diagram type

1. Create `src/diagrams/<type>/` containing `model.ts`, `normalize.ts`, `layout.ts`, `view.ts` using Effect UI, and `drawio.ts`. Take text widths, the 4px grid, the dot pattern and the draw.io helpers from `src/diagrams/shared/`.
2. Implement the `DiagramRenderer` interface from [`src/diagrams/registry.ts`](../src/diagrams/registry.ts). Build a `CuratedView` (from `src/diagrams/shared/svg.ts`) and pass it to `renderCuratedSvgString` and `renderDiagramHtml`. Add the type's engine name to `CuratedEngine` in `src/engine.ts`.
3. Register the renderer in `CURATED_RENDERERS` under the `diagramType` string returned by `mermaid.prepare()`.
