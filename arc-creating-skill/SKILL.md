---
name: arc-creating-skill
description: Creates or revises a skill.
disable-model-invocation: true
---

# Creating skills

Create or revise a skill so it predictably changes agent behavior without carrying unnecessary context. Code, types, and tests enforce mechanics; skills hold only durable judgment.

## Steps

1. **Classify invocation.** Default to manual-only (`disable-model-invocation: true` plus `agents/openai.yaml`). Set up by [INVOCATION.md](INVOCATION.md). For repo-local judgment skills (`design-principles`, `project-goals`, `empirical-research`), scaffold in `.agents/skills/` from [examples/elemental-skills/](examples/elemental-skills/). Completion: mode, reason, and harness files are in place.
2. **Draft the behavior spine.** Write the smallest ordered steps with a checkable completion criterion on each. Completion: every step states how the agent knows it is done.
3. **Disclose reference.** Keep always-needed steps in `SKILL.md`; move branch templates, rubrics, and recipes to sibling files with pointers stating when to read them. Completion: `SKILL.md` stays short and every pointer names its trigger.
4. **Prune and shift left.** Apply [`GREAT_SKILL_PRINCIPLES.md`](GREAT_SKILL_PRINCIPLES.md). Move any rule a lint, type, or test can enforce out of prose, and delete zero-lift lines. Completion: every remaining line holds durable judgment or invocation behavior.
5. **Add eval hooks.** Add or update `evals/evals.json` with at least one positive path and one adjacent negative. Completion: runnable coverage exists or deferral is stated.
6. **Check and eval it.** Run `node scripts/check-skill-rules.ts`, `node scripts/check-text.ts`, and `npx -y arc-skill-eval audit <skill>`. For edits to behavioral prose, run a blinded A/B comparison against baseline (per [GREAT_SKILL_PRINCIPLES.md](GREAT_SKILL_PRINCIPLES.md)) and drop edits with zero lift, or state why the model eval was deferred. Completion: static checks pass and behavioral lift is verified or explicitly deferred.
7. **Report the contract.** Summarize changed files, invocation mode, disclosed references, eval status, and assumptions. Completion: the user can run or install the skill from the paths given.

## Output contract

Produce file changes, not just advice, when asked to create or revise a skill. Make the smallest safe assumption and state it rather than blocking unless the skill name is ambiguous.
