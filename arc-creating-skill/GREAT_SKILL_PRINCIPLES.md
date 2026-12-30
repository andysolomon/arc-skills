# Great Skill Principles

Use this reference when creating or reviewing a skill.

## Invocation

- **Manual-only** is the default. It costs no context and never fires by surprise, but the user has to remember the skill.
- **Model-invoked** pays context load every turn, so use it only when the user wants the skill to start by itself.
- If many manual-only skills accumulate, create one router skill rather than making every helper model-invoked.

[INVOCATION.md](INVOCATION.md) has the settings.

## Information hierarchy

1. Inline steps: ordered actions needed every run.
2. Inline reference: short rules needed by most runs.
3. Disclosed reference: branch-specific or long material behind a context pointer.

A context pointer must say when to read its file. If a target is always required, either sharpen the pointer or inline the material.

## Completion criteria

Every step needs a checkable completion criterion. Strong criteria are both clear and demanding: "every linked markdown reference resolves" is better than "review links".

## Leading words

Use compact pretrained concepts to steer behavior. A strong leading word can replace repeated explanation; a weak one like "be thorough" is usually a no-op.

## Pruning checks

- **Duplication:** one meaning in multiple places. Keep one source of truth.
- **Sediment:** stale or irrelevant layers. Delete instead of adding caveats.
- **Sprawl:** `SKILL.md` is too long to scan. Disclose reference or split by branch/sequence.
- **No-op:** a line the model would follow anyway. Delete or replace with a sharper instruction.

## Minimum quality bar

- Frontmatter has `name`, `description` and, unless model-invoked, `disable-model-invocation: true` plus `agents/openai.yaml`.
- Mechanical rules live in lint, types, or tests; prose holds only durable judgment.
- Behavioral prose edits prove lift in a blinded A/B `arc-eval` run; zero-lift rules are deleted.
- Long templates/checklists live in sibling files, and `evals/evals.json` covers positive and adjacent-negative paths.
