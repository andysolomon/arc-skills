# Invocation

## Manual-only

Each harness has its own switch, so set both:

1. `SKILL.md` frontmatter: `disable-model-invocation: true`. Claude Code and Pi then leave the skill out of the model's context, and only the user can start it.
2. `agents/openai.yaml`, because Codex ignores that frontmatter key:

   ```yaml
   interface:
     display_name: "<Human name>"
   policy:
     allow_implicit_invocation: false
   ```

Write the description for a person choosing from a menu: one plain sentence of at most 70 characters on what the skill does, such as "Fixes a filed bug and opens a PR." Leave out "use when", triggers, features and options. What the skill is *not* for goes in the body.

The user starts it with `/name` in Claude Code, `$name` in Codex, and `/skill:name` in Pi.

## Handoffs between manual-only skills

Claude Code's Skill tool refuses a manual-only skill, even when another skill calls it, and manual-only skills can't be preloaded into subagents. A skill whose steps hand work to another one needs this line before its first `##` heading:

> **Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

`scripts/check-skill-rules.mjs` fails in arc-skills when the line is missing or different.

## Model-invoked

Only when the user asks for it. Leave both switches out, and write a description that says what the skill does, when to use it, and the nearest requests it is not for. Every such description is in the context of every session. In arc-skills, also add the name to `MODEL_INVOKED` in `scripts/check-skill-rules.mjs`.
