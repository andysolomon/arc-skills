---
name: arc-formal-verification
description: Checks promises about code with fast-check, TLA+, Lean and Bend.
disable-model-invocation: true
---

# Formal verification

The unit is a **claim**: one promise in a plain sentence, the harm if it breaks, the spec that checks it, the code it describes, a bridge to that code, breaks, and limits. Claims live in the repo, in a `formal-<app>` skill, and `formal.mjs verify` runs them all.

A proof about a model says nothing about the code until something compares the two. The **bridge** runs the real code beside the model and fails when they differ. Without one, the tool reports the claim as `MODEL`, and so do you.

`<skill-dir>` is this skill's folder. [example/](example/) is a finished formal skill for a small web app, with one TLA+ claim and one Lean claim. Read both claims before writing one. Copy their shape, not their promises.

**Not for:** driving the running app (`arc-feature-map`), ordinary unit tests, finding the cause of one bug (`arc-bug-finder`), or drawing a state machine.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Pick the mode

Look for `formal-*` under `.agents/skills/`, `.claude/skills/` or `.cursor/skills/`.

- **None, or a promise it has no claim for:** Build.
- **Claims, and a change to the code:** Check a change.
- **Claims, and a request to audit or refresh them:** read [references/audit.md](references/audit.md) and follow it.

Completion: the mode, and the skill's folder, are stated.

## Build

1. **Choose the target.** Read the code and list three to five promises whose break would harm a user, with the events or inputs that tests rarely reach: a reply lost after the write, two tabs, a crash between two writes, an empty list, the largest number. Find them with the four questions in [references/finding-promises.md](references/finding-promises.md). Pick the one where the harm is worst and the cases are too many to test. When the user named no promise, offer the ranked list as that page says and build the one they pick. Say no when nothing qualifies. A page that only reads data does not need a proof. Completion: the promise and the harm are one plain sentence each, every function that can break the promise is listed, and the report will say why the others were passed over.
2. **Choose the tool by the question and the shape of the code.**

   | The question, and the code | Use |
   |---|---|
   | Can some order of events break it? The code has state that requests, retries, tabs or workers change | TLA+: [references/tla.md](references/tla.md) |
   | Does it hold for every size of input? The promise fits in a line, and the function is small enough to copy step for step | Lean: [references/lean.md](references/lean.md). Bend, when the code is or will be written in it: [references/bend.md](references/bend.md) |
   | Does this function in Rust, C, Dafny, Go or Java meet its contract? | a verifier that reads that code itself, such as Kani, Verus, CBMC, Dafny, Gobra or JBMC, as a `command` claim |
   | Does it hold for every input? The code is pure but too large to copy, such as a renderer, a parser, a layout or a formatter | property tests on the real code with fast-check or the project's own library, as a `command` claim: [references/property.md](references/property.md). Call it testing, not proof |

   Prefer the tool that reads the code over a model of it. When the user names a tool that does not fit, such as TLA+ for code with no events and nothing running at once, say so and why, and name the one that fits. Completion: the tool is named, with the reason.
3. **Lay out the skill.** Make `.agents/skills/formal-<app>/` with `scripts/` and `claims/<id>/`, and link it with `mkdir -p .claude/skills && ln -s ../../.agents/skills/formal-<app> .claude/skills/formal-<app>`. Where the repo keeps its project skills in another folder, use that one. When `git check-ignore` says the folder is ignored, leave `.gitignore` alone and say that committing it takes `git add -f`. Copy `<skill-dir>/assets/formal.mjs` into `scripts/` and don't edit the copy. Run `node scripts/formal.mjs setup tla` or `setup lean`. It fetches pinned tools, checks them by SHA-256 and keeps them in `~/.cache/arc-formal`. Lean takes 600 MB to fetch and 3 GB on disk, so say so before you run it. Completion: `setup` says `ready` or `have`.
4. **Write the model from the code, not from the intent.** Read the tool's reference now. One indivisible step in the code is one step in the model, under the code's names. A step the code takes in two parts, such as a write and then its reply, is two steps. Model the outside as it behaves: the network drops, delays, reorders and repeats messages, and processes stop halfway. Completion: each part of the model is in `map` with an anchor in the code, and you have opened each anchor.
5. **Write `claim.json`** in the format of [references/claim-format.md](references/claim-format.md). Write `assumptions` and `notCovered` as you notice them, not at the end. A `TODO` line marks a part still to come, such as the bridge. `run` works without it. Completion: `formal.mjs check <claim>` prints no `ERROR`.
6. **Run it.** `formal.mjs run <claim>`. For each failure, decide which is wrong: the model, the promise or the code. For property tests, the model is the generator or the check. Decide by reading the code at the steps of the counterexample. Fix a wrong model. Fix the promise only when the code or its docs show that nobody made it. Wrong code is a finding. Keep the property, list it in `findings`, replay it on the real code, and leave the code as it is unless you were asked to fix it. Never weaken a property, narrow a bound or add an assumption to make a run pass. Completion: each failure is named as one of the three, with the line of code that settles it.
7. **Write the bridge.** It imports or runs the real code, never a copy. For TLA+ it takes every step in `$EDGES`, compares what the code does with what the model says, and checks that the code does nothing where the model has no step. For Lean it runs the proved functions and the real ones on the same inputs. A bridge that reads the source text instead of running it shows nothing. A `TODO the bridge runs <file>` line names code that could change unnoticed. Add that file to `covers`. Completion: `run` prints `bridge: the model agrees with <n> cases`, `<n>` is as large as the cases you meant to compare, and no `TODO` is left but breaks.
8. **See it fail.** Each property needs a break in the spec that makes that property fail. A break changes a step of the model, never the property. The bridge needs breaks in the real code, at least one for each code file in `map`. Write the mistake a person would make there, such as a lost guard, a swapped order, a lost transaction or a new key on retry. Read the difference each break prints. A mistake noticed only by a side effect means that the bridge does not compare the main result, so make it compare that. For property tests, an uncaught break means either that the generator never makes the input that shows it, or that the broken line can't be reached. Find which, as [references/property.md](references/property.md) says. Set the number of runs above what the slowest break needed. Completion: `formal.mjs break <claim>` prints `caught` for each, and the difference is the mistake you meant.
9. **Draw it.** `formal.mjs chart <claim>` prints the claim as Mermaid. For TLA+ it draws the states and steps, named by the `chart.mjs` you write as [references/chart.md](references/chart.md) says, with each state that breaks a promise in red. For Lean it draws what each theorem rests on, down to the code. Show the chart to whoever asked. They know whether the app should behave that way, and a wrong model is easier to see than to read. Completion: a person, or you as the reader named in the report, followed each arrow, and any arrow that should not exist is settled as in step 6.
10. **Write the skill's `SKILL.md`** from [example/SKILL.example.md](example/SKILL.example.md). Name what the bridge needs, such as a database, in the claim's `needs` and here. Completion: every command in it was run as written, with nothing left over from your own shell.
11. **Sync and try it.** `formal.mjs verify <claim>`, then `formal.mjs sync <claim>`. Then act as the next person. Make one change to covered code that breaks the promise in a way no listed break does, run `verify` as the new skill's own text says, see it fail, and undo the change. When `verify` does not catch it, make the bridge compare the part that changed, add the change to `breaks`, and try another. Last, run `verify` in a fresh clone with the skill folder in it. Completion: the last change you tried failed, and in the clone `verify` exits 0.
12. **Report** as the Report section says. Completion: the reply has each part that section lists, in its order.

## Check a change

1. `formal.mjs check`. No `STALE` and no `ERROR` means that no covered code changed. Completion: the stale claims are listed.
2. `formal.mjs verify <stale claims>`. A `FAIL` on the bridge means that the code no longer does what was checked. A `STALE` with a passing bridge means that nobody has yet confirmed the map. Completion: each result is read, not only the exit code.
3. For each stale claim, read the diff it prints and settle the claim as one of these, with the line that shows it:
   - **no effect**: nothing to change.
   - **the claim no longer describes the code**: update the model, map and bridge first, then run.
   - **the promise changed on purpose**: name the request, commit or doc that says so.
   - **the change breaks the promise**: report it with the counterexample.

   Look too for what the change adds that no claim covers: a new writer of the same state, a new caller, a new event. Completion: one of the four for each claim, with evidence.
4. `formal.mjs sync <claim>` for a claim that passes and that you confirmed. Never sync to clear a warning. Completion: `check` exits 0, or the reply says which claim is left stale and why.

## What a result means

| The tool says | It means | It does not mean |
|---|---|---|
| `holds in all <n> states` | no order of events within the bounds breaks it, in the model | it holds with more clients, or in code the bridge did not reach |
| `is proved of the model, for every size` | the statement printed after it follows from Lean's own axioms | the statement says what you wanted. Read it |
| `the model agrees with <n> cases` | on those cases the code did what the model does | the code agrees everywhere |
| `the code was checked on <n> cases` | the property held on those inputs of the real code | it holds on inputs the generator can't make |
| `MODEL` | nothing compared the model with the code | anything about the code |
| `TODO` | the claim is unfinished, and can't be synced | the part that ran is wrong |
| `STALE` | the code changed since someone confirmed the claim | the promise is broken |
| `FINDING` | a known break of the promise, still there | permission to ignore it |

## Report

Lead with the promise in plain words and the tool's verdict line. Exit 0 is not the verdict. A claim with a known finding exits 0 while its code breaks the promise. Then give the counts the tool printed, the bridge's count, and how many breaks were caught. Tell a counterexample as steps in the code's words, with file and line for each, and say whether you replayed it on the real code. Show the chart from `formal.mjs chart`, and each bug as its numbered path. Then list the assumptions and what is not covered, in full. Say "proved" only of a Lean theorem or a Bend law, and say what it was proved about and which checker did it. For TLA+ say "checked, with two notes and two posts each" or whatever the bounds are. For property tests say "no failure in 1,000 generated diagrams, seed 7" or whatever ran.

Where `arc-feature-map` has a map of the app, add a counterexample a user can cause as a path in it. A page with the charts goes through `arc-html-response`. Where pstack is installed, its `/statechart` draws a small model written for discussion, before there is code to check.
