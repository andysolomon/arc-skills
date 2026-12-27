---
name: arc-creating-evals
description: Writes evals for a skill.
disable-model-invocation: true
---

# Creating Evals for a Skill

Write an `arc-skill-eval` suite, `evals/evals.json`, next to an existing skill's `SKILL.md`. The leading word is **signal**: a few cases that fail when the skill breaks. Not for ordinary unit tests, for changing the skill under test, or for choosing between two ways of doing something (`arc-eval`).

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Summarize the skill.** Find the target folder, the nearest ancestor with a `SKILL.md`; or ask as [Ask](#ask) says. Read the name, description, invocation mode, steps, expected tools and files it creates or edits. Give the user one paragraph and ask whether it is right. Completion: the user confirmed the summary.

2. **Define success with the user**, in four dimensions. Take what the request says, and [ask](#ask) for the rest:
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

5. **Write the files.** Put the suite in `<skill>/evals/evals.json`, in this shape, and the smallest fixtures that work in `<skill>/evals/files/`. `setup` is only for a case with a fixture:

   ```json
   { "version": "1", "skill_name": "<skill>", "evals": [{ "id": "...", "prompt": "...", "setup": { "kind": "seeded", "sources": [{ "from": "files/<fixture>", "to": "." }], "mountMode": "flatten-contents" }, "expected_output": "...", "assertions": [] }] }
   ```

   No `node_modules`, build output or credentials. Completion: `npx -y arc-skill-eval audit <skill>` has no `high` finding, and every fixture path exists.

6. **Run one case** with `arc-skill-eval run <skill> --case <id>`, pinning `--model` and `--judge-model` when the default is capped. In the arc-skills repo use `bash scripts/evals-opencode-go/run.sh <skill> --case <id>`, which starts the skill the way a user does. If the judge paraphrased instead of citing, tighten that assertion or make it deterministic. Completion: the case ran end to end, or the reply says why it couldn't.

7. **Report** the suite's path, the fixtures, cases per class, the result of the run and the command for the full suite. Completion: the user can run the suite from the reply.

## Ask

Ask only for what the request leaves open; when it is empty, that is all of it. Use the harness's own question tool, the one with options to pick from, when it has one. Otherwise ask numbered questions with lettered options in one message, so that `1a 2bc 3d 4a` is an answer. Read the skill first, so that the options come from its own steps. Put your pick first and mark it. Every question also takes the user's own words.

1. **Which skill?** Those without an `evals/evals.json` first, then those changed since theirs was.
2. **What proves that it worked?** The files, content or state its steps leave. More than one may be picked.
3. **What would be wrong?** A tool it must not run, a step it must not skip, a request that belongs to another skill.
4. **What should run at the end?** One case, the whole suite or nothing, on which model, with what you know of the cost.

When the skill isn't known yet, ask the first alone, then the rest in one round. That message has one line on what the skill does and the questions, nothing else. The answers stand as the confirmation in steps 1 and 2. Draft the cases only after them, show those as a short list to keep or drop, and one answer approves step 3.
