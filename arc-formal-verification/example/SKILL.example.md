---
name: formal-notes
description: Checks the Notes app's formal claims against the real code. With TLA+, that a note is stored once and never lost whatever the network does. With Lean, that the list shows every note once at any size. Use after a change to update, the commands, the Worker or the list, when a claim is stale, or before promising that notes can't be lost or doubled.
---

# Formal claims of Notes

Run from the repository root.

```bash
npm ci
F=.agents/skills/formal-notes/scripts/formal.mjs
node $F setup            # TLC, Java and Lean, pinned, in ~/.cache/arc-formal. Once per machine, 4 GB on disk
node $F verify           # everything, about a minute
```

| Claim | Promise | Checked with |
|---|---|---|
| `note-saved-once` | A note is stored at most once, and a note you added is never missing from the screen, whatever the network drops, delays or repeats. | TLA+: every order of events for two notes with two posts each, compared with the real `update`, `SaveNote` and Worker |
| `rows-shown-once` | The list shows every note once: no row twice and none hidden. | Lean: proved for lists of every length, compared with the real `update` and `view` |

`node $F show` prints what each assumes and leaves out. Read that before you repeat a promise to anyone.

`node $F chart note-saved-once` draws one note's life and the connection, and `node $F chart rows-shown-once` what each theorem rests on.

## After a change

```bash
node $F check                        # needs no tools: which claims the change made stale
node $F verify note-saved-once
```

- A bridge that fails: the code no longer does what was checked. The output has the state, what the code did and what the model says.
- `STALE`: read the diff it names. Update the claim if it no longer describes the code, run `verify`, then `node $F sync <claim>`. Sync only what you confirmed.
- A property that fails in the model: a counterexample, as steps with the code they stand for. Replay it on the code. Don't weaken the property.

A break's `find` text must be in the code once. When the code around it changes, write the break again so that it makes the same mistake.

## Limits

The bridge runs the Worker's class on Node's SQLite, not on Cloudflare. The model has one browser. Neither claim covers reloading the page or the cut at 200 notes.
