---
name: empirical-research
description: Validate new asks and skill ideas empirically against principles.
---

# Empirical research

Test new skill ideas, rules, or dependencies against evidence before building.

## Steps

1. **Check principles and goals.** Read `.agents/skills/design-principles/SKILL.md` and `.agents/skills/project-goals/SKILL.md`. Reject prose where a lint, type, or test belongs. Completion: alignment or conflict is stated.
2. **Read primary sources.** Inspect real harness code, CLI flags, docs, or repo transcripts instead of guessing. Completion: primary files, URLs, or command outputs are cited.
3. **Run a falsifying prototype.** Build the smallest throwaway experiment that could disprove the idea: an ablation test for prose, a planted bug for a check, or 2 to 3 real recent prompts for a workflow change. Completion: observed pass/fail evidence and falsification bar are recorded.
4. **Decide.** Build only when results show measurable lift over the simpler baseline; otherwise drop it and note why. Completion: explicit go/no-go verdict backed by evidence.
