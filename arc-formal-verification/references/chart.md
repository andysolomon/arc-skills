# Charts

`formal.mjs chart <claim>` prints Markdown with Mermaid blocks. It exits 1 when a promise breaks.

## TLA+

The chart is made from the whole checked state graph, at any size. Every model state gets a name in the reader's words, and an arrow is drawn where some step goes from one name to another. `chart.mjs` beside `claim.json` gives the words:

```js
export const charts = [{
  title: 'The life of one note',
  state: (vars) => (vars.phase.k1 === 'Saving' ? 'Saving' : 'Done'),   // what the reader sees or cares about
  step: (action, from, to) => (action === 'Submit' ? 'you press Add' : action), // what happens, or null to hide it
  group: (vars) => 'waiting',                                          // optional: a phase, for color
  colors: { waiting: 'yellow' },                                       // blue orange purple yellow teal tan pink
}];
```

`vars` is a state as in `EDGES`: a set is `{ set: [...] }`, a function is an object.

- **Name states and steps as the reader would**: "Marked saved", "the reply arrives". No variable or action names.
- **One chart for one thing.** Follow one note, one order, one connection, and let steps of the others stay inside a name. Add a second chart rather than names like "Saving and offline".
- **Aim for 20 arrows or fewer**, by giving like states one name. Split a name when a difference matters to the reader, such as "saving" and "saving, and already stored".
- **Name the break**: a state such as "Stored twice", even when it can't happen today. It appears, in red, only if it becomes reachable.
- **`Unclear`** means that one step from one place has two outcomes. Name what decides it. Otherwise the reader sees chance where there is a rule.
- **Hide a step** with `null` only when it is noise. The tool refuses to hide the only way to a state or the only way out of one, and lists what is hidden.
- The functions depend on their arguments alone.

Red comes from TLC, never from your words or from `findings`. A name that stands only for broken states is `breaks`. When no chart names the break, each name that holds some is `mayBreak`, and the output asks for a name. Each bug's shortest path is printed as numbered steps, in the words of the chart that shows most of it, under the comment that stands above the property in the spec. Write that comment as a sentence a user would agree to.

## Lean

Nothing to write. The chart shows the promise, its theorems, and the lemmas and definitions each rests on as Lean has it, down to the code files the bridge compares. Doc comments (`/-- ... -/`) are the words. Green is proved by the rules of `run`. A dotted arrow is a comparison on cases, and the proof covers only what is above it.

## Show it

Give the blocks as `mermaid` code, or as a page through `arc-html-response`. Beside the chart, say what the model leaves out, since a reader takes a picture for the whole. For each bug path, replay it on the real code. When it does not happen there, treat the model as wrong until you find why.
