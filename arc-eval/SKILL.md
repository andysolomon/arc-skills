---
name: arc-eval
description: Finds which of two ways works better, and what each costs.
disable-model-invocation: true
---

# Arc eval

Answers "which way of doing this is better, and what does it cost?" for any A against any B: a tool, a prompt, a model, a workflow, an instruction. Each way is a **side**: a command that takes a prompt and leaves its work in a folder. A **check** is any command that says pass or fail.

`<skill-dir>` is this skill's folder. Its scripts are TypeScript on Effect and Effect UI, and need Node 24.2 or newer. When the skill's `node_modules` folder is missing, run `npm install` in `<skill-dir>` once. When you change them, stay on `effect`, `effect/cli`, `effect/ui` and `@effect/platform-node`, in `.ts` files.

**Not for:** testing one skill again and again (`arc-skill-eval`, the command line tool, with cases from `arc-creating-evals`), or a promise about code that must always hold (`arc-formal-verification`).

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Question.** Settle five things: what A and B are, the decision, what a pass is, which real requests to use, and the most to spend. Take what the request already says. Ask for the rest as [Ask](#ask) says, and when the request is empty, ask for all of it. Then write one sentence that names A, B and the decision, and one that says what result would change the user's mind. When none would, say so and stop. Completion: both sentences are written, the user has confirmed them, and A and B differ in one thing.
2. **Pass.** Decide what good is before anything runs. Read [../arc-creating-evals/ASSERTIONS.md](../arc-creating-evals/ASSERTIONS.md) for how to word a check. A script decides whatever a script can. When looks or tone matter, that is part of the pass: ask a judge, or have the user look. A judge is a setting like a side, and its model is not one on trial. Completion: each case has pass rules the user has seen.
3. **Cases.** Take two or more requests the user really made, with the files they were made on, and run them in the setup the user has. Their own instruction files belong in it: a line there can undo what is on trial. Lay the eval out as the header of [scripts/run.ts](scripts/run.ts) says, in a folder on a disk, such as `~/.cache/<name>`. Take each side's command from [references/tools.md](references/tools.md). Completion: every side and case has its files, and each check passed on a good answer you made by hand.
4. **Pilot.** Tell the user what one run may cost, then run one: `node <skill-dir>/scripts/run.ts <eval> --budget <usd> --case <c> --side <s>`. Open what it left in `runs/`, not only the verdict: `work/`, `reply.txt`, `changes.diff` and `log.jsonl`. Look at a page or picture as its reader would. Confirm that what is on trial reached one side and not the other. Ask yourself whether the check is right about this answer. After a change to a check, `--recheck` grades again without the model. Completion: you have said what you saw, and what you changed.
5. **Run.** From the pilot, tell the user the number of runs and the cost, and wait for a yes unless they already set a limit that covers it. Then `run.ts <eval> --budget <usd> --times <n>`, with 3 or more of each. It takes the sides in turn, one run at a time, and carries on where it stopped. Never raise the budget unasked. Completion: every side has the same number of runs of every case.
6. **Grade.** `node <skill-dir>/scripts/tally.ts <eval>`. Add `--html <file>` for the table as a page to share. Exit 1 means that a run broke or the counts are uneven: settle that first. Read each failure and say whether the side or the check was wrong. An `unknown` cost stays unknown. Completion: the table has no `BROKEN` or `UNEVEN`, and each failure has its reason.
7. **Decide.** Lead with the answer, or with "no difference shown". Three runs show a large difference only. When the ranges overlap, or one run decides it, say so. Then give the table, the exact models, the number of runs, what it cost beside what you said it would, and what was not tested. A finding holds for the models and cases it was run on. Completion: the reply has all of these.
8. **Keep the lesson.** When A or B is a skill, offer its failure as a case in that skill's `evals/evals.json`, through `../arc-creating-evals/SKILL.md`. Delete the eval's `runs/` once the user has what they need. Completion: the case is written or declined, and nothing is left running or on the disk that the user did not ask for.

## Ask

Use the harness's own question tool, the one with options to pick from, when it has one. Otherwise ask numbered questions with lettered options in one message, so that `1b 2a 3c 4b` is an answer. Ask one round of at most four, then a second only for what the first left open. Look first, and offer what you found: the user's skills and instruction files, the models their tools have, requests from the repo's history, tests that already exist. Put your pick first and mark it. Every question also takes the user's own words.

1. **What are you choosing between?** Two models or effort levels; an instruction or skill, with and without; two prompts; two tools or workflows. Then name the exact two.
2. **What makes a result good?** A test or command that exists; facts that must be in it; how it looks or reads, by the user, or by a judge whose model is neither A nor B.
3. **Which requests should it run on?** Two or three real ones you found, by name.
4. **How much may it cost?** Three limits, each with about how many runs it buys.

End with the plan in a few lines: A, B, cases, pass, limit. One yes starts the pilot.

To read the cost of logs that already exist, or to test what happens late in a long session, read [references/logs.md](references/logs.md).
