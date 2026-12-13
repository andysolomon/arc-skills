---
name: arc-creating-evals
description: Writes evals for a skill.
disable-model-invocation: true
---

# Creating Evals for a Skill

Write an `arc-skill-eval` suite, `evals/evals.json`, next to an existing skill's `SKILL.md`. The leading word is **signal**: a few cases that fail when the skill breaks. Not for ordinary unit tests, or for changing the skill under test.

## Steps

1. **Summarize the skill.** Find the target folder, the nearest ancestor with a `SKILL.md`; ask if it is ambiguous. Read the name, description, invocation mode, steps, expected tools and files it creates or edits. Give the user one paragraph and ask whether it is right. Completion: the user confirmed the summary.

2. **Define success with the user**, in four dimensions:
   - **Outcome:** which file, content or state proves it worked?
   - **Process:** which tools or commands must, or must not, run?
   - **Style:** does tone or structure matter?
   - **Efficiency:** is there a limit on tool calls or time?

   Completion: each dimension has an answer or "doesn't matter". Assert nothing else.

3. **Draft the cases**, 6 to 10 of them:
   - **Golden path**, 1 to 3: real work on a fixture, one for each code path that really differs.
   - **Edge**, 1 or 2: malformed input, an ambiguous request, or a conflict with existing state.
   - **Adjacent negative**, at least 1: a request that looks like this skill's job and isn't. The skill should say so and name the right one.
   - **Routing**, only for a model-invoked skill: one prompt per trigger in its description. A manual-only skill needs none.

   Each case has an `id` (kebab-case, no slashes or spaces), a realistic `prompt`, an `expected_output` and `assertions`. A skill that calls a live API gets cases that plan or refuse the call, never ones that make it. Completion: the user approved the list.

4. **Write the assertions**, 2 to 5 per case, deterministic ones first. Read [ASSERTIONS.md](ASSERTIONS.md) for the types and wording. Completion: each case has an assertion that would fail if the skill did nothing.

5. **Write the files.** Put the suite in `<skill>/evals/evals.json`, with `skill_name` set to the skill's name, and the smallest fixtures that work in `<skill>/evals/files/`. No `node_modules`, build output or credentials. Completion: the JSON parses and every fixture path in it exists.

6. **Run one case** with `arc-skill-eval run <skill> --case <id>`, pinning `--model` and `--judge-model` when the default is capped. In the arc-skills repo use `bash scripts/evals-opencode-go/run.sh <skill> --case <id>`, which starts the skill the way a user does. If the judge paraphrased instead of citing, tighten that assertion or make it deterministic. Completion: the case ran end to end, or the reply says why it couldn't.

7. **Report** the suite's path, the fixtures, cases per class, the result of the run and the command for the full suite. Completion: the user can run the suite from the reply.
