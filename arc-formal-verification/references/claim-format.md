# Claim format

One folder per claim: `claims/<id>/claim.json`, the spec, the bridge, and `chart.mjs` with the words for its chart ([chart.md](chart.md)), and `sync.json`, which the tool writes. Editing the chart's words does not make a claim stale. The id says the promise (`note-saved-once`), not the tool.

| Field | Holds |
|---|---|
| `kind` | `tla`, `lean` or `command` |
| `promise` | one sentence a user would understand |
| `harm` | what happens to them when it breaks |
| `bounds` | how much was checked: "two clients, three messages each". For Lean: what the bridge compared |
| `assumptions` | what must be true of the world, the platform or other code |
| `notCovered` | what someone might think is covered and is not |
| `spec` | the `.tla` or `.lean` file |
| `invariants`, `temporal` | TLA+: names of properties in the spec |
| `constants` | TLA+: lines for the config, such as `"Keys = {k1, k2}"` |
| `deadlock` | TLA+: `true` to fail when nothing more can happen |
| `theorems` | Lean: names of the theorems that are the claim |
| `reaches` | TLA+: state expressions that must be reachable. Lean: whole `example`s that meet the theorems' conditions. Without these a pass can be empty |
| `map` | `{ "model", "code", "anchor" }`: a part of the model, the file, and text found once in it. `{ "model", "outside" }` for a step the world takes |
| `helpers` | Lean: `{ "name": "why it stands for no code" }` |
| `covers` | more files or folders whose change makes the claim stale: types, callers, SQL, the lockfile when a dependency does the work. The tool names files that a Node bridge loads and this leaves out |
| `ignores` | `{ "file": "why a change in it cannot matter" }`, for files the bridge loads without using |
| `needs` | what the bridge needs on the machine, such as `"Postgres: DATABASE_URL"` |
| `bridge` | an executable in the claim, or else `noBridge`: the reason there cannot be one |
| `run` | `command`: the program and its arguments. A name with `/` is in the claim, such as `"./check.sh"`. A bare name is on PATH |
| `properties` | `command`: the names of the rules the program checks, such as `["nothing_off_canvas", "messages_in_order"]`. Without it the one property is `run`. Needed to record a finding |
| `breaks` | see below |
| `findings` | `{ "property", "says" }`: a property that does not hold of the code today. The run must still show it failing. Lean: a theorem that the code is wrong, reported as a FINDING when it proves. `command`: see below |
| `timeout`, `memory` | seconds for each tool run (300), and TLC's heap (`"2g"`) |

## Map

TLA+: each action that `Next` names, under its own name. Lean: each `def`, `abbrev`, `structure` and `inductive`. The tool compares these lists with the spec, so a part nobody tied to code is an error.

A part that is in two places has two lines. An anchor is the shortest text that names the place and is in the file once: a function's signature, the SQL, the branch. Moving it makes the claim stale, which is what you want.

## Bridge

Runs with the repo as its working directory and these variables:

| Variable | Holds |
|---|---|
| `CODE_ROOT` | the code to run. Use this, never a path of your own. For a break it is a copy with the break in it |
| `CLAIM_DIR`, `SPEC` | the claim's folder, and its spec |
| `EDGES` | TLA+: a file with every step in the state graph, one JSON per line: `{ "action", "from", "to" }`. A set is `{ "set": [...] }`, a sequence is an array, a record or a function is an object, and a model value is its name |
| `WALKS` | TLA+: paths from a first state that together take every step, one JSON list per line. The numbers are line numbers in `EDGES`, from 0 |
| `LEAN` | Lean: the pinned `lean`. `lean --run "$SPEC"` runs its `main` |
| `FINDINGS` | the properties listed in `findings`, separated by spaces |

- Agreement: print `compared <n>` and exit 0. Count comparisons of the code's behaviour, not lines of source.
- Disagreement: print `differ <n>`, then the first one, and exit 1.
- Anything else is a crash, and shows nothing. Code under a break may throw: catch that and count it as a difference.

A `command` claim's program has the same contract. For a verifier that reads the code, `<n>` is the number of functions or harnesses it checked. For property tests, `<n>` is the number of generated inputs that ran.

A `command` claim records a known bug as a property in `findings`. The program checks each property in `$FINDINGS` apart from the rest. It prints `finding <property>` and then the smallest case that breaks it, or `holds <property>` once it no longer breaks. Neither counts toward `differ` or the exit code. The other properties fail the run as before, so the breaks still show something while the bug is there. A program that says nothing about a property in `$FINDINGS` is an error.

Pack the state and the code's data into one comparable form and compare all of it, including what the code must not touch. Count the calls it starts, such as requests, writes and timers, as part of the result.

## Breaks

`{ "name", "in", "find", "replace", "fails" }`. `name` says the mistake in plain words.

- `"in": "spec"`, `"fails": "<property>"`: the property must fail on the broken spec, after at least one step. The break may not touch the property. A Lean one also has `disproof`, a proof of the opposite of that theorem as the broken spec states it. A proof that stops compiling shows nothing by itself.
- `"in": "<code file>"`, `"fails": "bridge"` (or `"run"` for a `command` claim): the tool copies the repo as it is on disk, makes the break in the copy, and runs the bridge on it. Your working files are never touched. `node_modules` is linked, and a workspace package in it is the copy's own.

## Results

`verify` is `check`, `run` and `break`. Exit 0: every result is as the claim records it. Read the verdict line, since a claim can record a finding or have no bridge. 1: a property, the bridge or a break failed, or the claim is stale or unfinished. 2: the claim, the bridge or a tool is wrong, so nothing was shown. `sync` writes `sync.json` only after `run` and `break` passed on exactly these files.
