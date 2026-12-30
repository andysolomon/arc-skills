---
name: empirical-research
description: Validate new ideas against principles with primary sources and prototypes.
---

# Empirical research

Test new asks, dependencies, and workflow changes empirically before committing.

## Steps

1. **Check principles and goals.** Compare the proposal against `.agents/skills/design-principles/SKILL.md` and `.agents/skills/project-goals/SKILL.md`. Completion: fit or conflict is stated.
2. **Read primary sources.** Inspect real code, logs, specs, or APIs rather than guessing. Completion: primary evidence is cited.
3. **Run a falsifying prototype.** Build the smallest experiment that could prove the idea wrong (ablation run, planted bug, or benchmark on real data). Completion: measured before/after or pass/fail result is recorded.
4. **Decide.** Build only if evidence shows real lift; otherwise drop it and note why. Completion: explicit go/no-go decision.
