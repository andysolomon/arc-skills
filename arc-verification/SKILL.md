---
name: arc-verification
description: Picks the tests a change needs.
disable-model-invocation: true
---

# Verification

Code that nobody read line by line needs evidence instead. No single kind is enough, and nobody can afford all of them, so the work is choosing: name what can go wrong, then give each risk the cheapest check that would see it.

The menu is Cindy Sridharan's chart of 42 techniques in four stages: before production, at deploy, at release and after release. [references/techniques.md](references/techniques.md) has each one, with what it sees and what it misses. Read it before choosing.

Three rules make a check count:

1. **It can see the risk.** Name the mistake and say how the check would turn red. A unit test with a mocked database can't see a lost update.
2. **It has been seen to fail.** Break the code in that way and watch. A check that was never red is a guess.
3. **The author of the code did not also decide what is right.** Expected values come from the request, the spec, another implementation, a law that must hold, or a person. A test that an agent wrote by reading its own code repeats the code's mistakes.

`<skill-dir>` is this skill's folder.

**Not for:** driving the app (`arc-feature-map`), writing a model or proof (`arc-formal-verification`), reviewing one pull request (`arc-pr-review-loop`), or testing an agent skill (`arc-creating-evals`).

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Pick the mode

- **A change to trust or ship:** Plan a change.
- **"What are we missing?", a test strategy, a new repo:** Audit a repo.

Completion: the mode is stated.

## Plan a change

1. **Read the change and what it can reach**, not only the diff: callers, stored data, other services, who uses it, how it is undone. Completion: one sentence each on what it does, who is hurt when it is wrong, and how it is rolled back.
2. **List the risks**, three to eight, each as a mistake with a harm: "a retry charges twice". Cover input, order and timing, data already stored, other services, load, security, people's understanding, and undo. Cross out what cannot happen here, with the reason. Completion: each risk names the code or data it is about.
3. **See what exists.** `node <skill-dir>/scripts/inventory.ts <repo>`. It reads files and runs nothing from the repo. It needs Node 24.2 or newer, and one `npm install` in `<skill-dir>` when the skill's `node_modules` folder is missing. `not found` means that no file it knows showed it: look by hand before saying it is missing. Completion: for each risk, the checks that exist and can see it, by name.
4. **Match each risk to a check.** Earliest stage that can see it, cheapest there, one check for each risk and two for a risk that loses money, data or safety. Some risks can only be seen in production: real traffic, real data, real scale. Give those a release step with a number and an undo, not another unit test. Completion: a table of risk, check, stage, how it turns red, and state: `ran`, `to write`, `to run in production`, or `accepted` by a named person.
5. **Do the part that is yours.** Run what exists. Write what is missing before production, smallest first. Hand over the two large ones: a user-visible path to `arc-feature-map`, an event order or an all-sizes rule to `arc-formal-verification`. Don't deploy, shift traffic, flip a flag, load a shared system or cause a fault in one without being asked. Completion: no row is `to write`, or the reply says why it is.
6. **See each new check fail.** Break the code as the risk says, run the check, see red for that reason, and undo. For a whole test file, use a mutation tool or break five lines by hand. Completion: each check has the mistake it caught, and `git diff` shows that no break is left.
7. **Plan the release** for the rows that need production: who sees it first, the number to watch, the value that stops it, how long, and the undo, tried once. Completion: someone else could run it from the text.
8. **Report** as below.

## Audit a repo

1. Run the inventory, and read the CI files and the last incidents, reverts and bug fixes. Completion: what runs, what exists and never runs, and which past bugs nothing would catch today.
2. List the repo's real risks from what it does and what went wrong. Completion: five to ten, worst first.
3. Match as in step 4 above. A check that never failed and catches none of the risks is a cost: say so. Completion: the table, with gaps marked.
4. Recommend at most three additions, in order, each with the risk it removes, the first thing to write and what it costs to keep. Don't recommend a technique because it is on the chart. Completion: each would have caught a named past bug or sees a named risk.

## Which check sees it

| The mistake | Look here first |
|---|---|
| wrong result for an input | property based tests, then unit tests for the cases people argued about |
| wrong for some order of events, a retry, two people at once | formal verification with TLA+, then integration tests on the real database |
| a rule that must hold at every size | formal verification with Lean, or property based tests |
| crashes or hangs on hostile input | fuzz tests; for UI invariants, random-click property fuzzing (`bombadil`) |
| a user can't do the thing any more | `arc-feature-map`, functional/acceptance tests, and fresh-agent adversarial attack (slow network, huge data, rapid clicks, mid-action close) |
| another service changed, or we broke its client | contract tests, tap compare |
| tests that pass whatever the code does | mutation tests. Coverage shows what never ran, not what is checked |
| the rewrite differs from the old one | shadowing or tap compare on real requests |
| data already stored doesn't fit | a migration run on a copy of production data, and its undo |
| slow, or falls over | benchmark, load and soak tests, then canarying with real traffic |
| the config is wrong there and right here | config tests, smoke tests after deploy |
| someone gets in, or sees what is not theirs | threat modeling, then tests for each rule it finds, static analysis, penetration tests |
| nobody understands the screen | usability tests with people. No tool sees this |
| a dependency dies | chaos testing, where someone has agreed to it |
| it broke and nobody noticed | exception tracking, monitoring with a threshold, on-call |

## Report

Lead with the verdict: ship, ship behind a flag or canary, or not yet, and the one risk that decides it. Then the table, with the command, the result and the caught mistake for each check you ran. Then what stays unproven and what would show it. Say `not run` where it was not run. Coverage, the number of tests and "CI is green" are not a verdict.
