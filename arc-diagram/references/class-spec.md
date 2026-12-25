# Class diagram specification

`classDiagram` sources are drawn curated: a card per class, laid out as [flowcharts](flowchart-spec.md) are.

## What is drawn

- Directions `TB`, `BT`, `LR` and `RL`, and up to 40 classes.
- Attributes over methods, each with its visibility, and its type at the right. A static member is underlined and an abstract one slanted.
- `<<interface>>`, `<<abstract>>` and other annotations as a tag. An interface's name is slanted, as an abstract class's is.
- Generic types: `Map~String, List~int~~` is `Map<String, List<int>>`.
- Inheritance `<|--`, realization `<|..`, composition `*--`, aggregation `o--`, association `-->`, dependency `..>` and the plain `--` and `..`, written either way round.
- One triangle for all the classes that extend a class, and one for all that implement an interface.
- A number or word at either end of a line (`Order "1" *-- "1..*" OrderLine`), and a label beside it.
- Namespaces, `note for` a class, labels (`class A["A name"]`), `click` links, `accTitle:` and `accDescr:`.

The legend names each kind of line the diagram uses.

## Annotations

Those of a [flowchart](flowchart-spec.md#annotations), by class name. A `focal-edge` may name its classes in either order.

```mermaid
classDiagram
  %% @arc focal-node: PaymentMethod
  %% @arc focal-edge: PaymentService->PaymentMethod
  PaymentService ..> PaymentMethod
```

Accent the class the design turns on.

## What falls back to Mermaid

- Its own styles, as in a flowchart.
- A lollipop interface (`()--`), or a note about no class.
- More than 40 classes, or a namespace inside one inside another. Split it.
- Rarely, more lines than fit beside a class: three from a class to itself, say.
