# Entity relationship diagram specification

`erDiagram` sources are drawn curated: a card per entity, and lines that meet the foreign key.

## What is drawn

- Entities left to right, or right to left with `direction RL`. `TB` is drawn as `LR`.
- A wide diagram in rows that run to and fro.
- A crowd around one entity in columns, or on both sides.
- Fields with their type, keys and comment.
- All cardinalities as crow's feet, and a non-identifying (`..`) line dashed.
- Aliases (`p["Person"]`), a relationship to itself, `accTitle:` and `accDescr:`.
- A join table dashed, tagged `JOIN`: two or more foreign keys, and no `PK` but those.

## Which field a line meets

A line runs from the parent's `PK` to a foreign key on the many side: the first of these that fits one field.

1. Named after the parent: `customer_id`, `customerId` or `fk_customer` for `CUSTOMER` or `customers`. This one needs no `FK` mark.
2. An `FK` ending in its name: `billing_customer_id`.
3. An `FK` named like the relationship: `reporter_id` for `USER ||--o{ ISSUE : reports`.
4. The entity's only `FK` left, for its only relationship left: `boss_id` for `EMPLOYEE ||--o{ EMPLOYEE : manages`.

Otherwise it joins the headers, as a many-to-many one always does. To move it to a field, mark that `FK` and name the relationship alike.

## Annotations

Those of a [flowchart](flowchart-spec.md#annotations), by entity name. A `focal-edge` may name its ends either way round. To hint an entity with spaces in its name, use an alias: `item["Line Item"]`.

```mermaid
erDiagram
  %% @arc focal-node: ORDER
  %% @arc focal-edge: CUSTOMER->ORDER
  CUSTOMER ||--o{ ORDER : places
  ORDER {
    uuid customer_id FK
  }
```

Accent the entity the model is about. A hint that names no entity is listed under `warnings`.

## What falls back to Mermaid

- Its own styles, as in a flowchart.
- A `subgraph`, or the `u--` cardinality.
- More than 30 entities. Split it.
