# Lean claims

The tool runs Lean 4.36.0 alone: no Mathlib, no build system, one file. `List`, `Array`, `Option`, `Nat`, `Int`, `BitVec`, `HashMap`, `omega`, `simp`, `decide`, `grind` and `induction` come with it.

## Write it

1. Copy the function's shape. Same branches, same order, same edge cases. Where the code uses floats, dates or overflow, the model must too, or `assumptions` must say why it doesn't matter. JavaScript numbers are not `Nat`. An integer claim holds up to 2^53, and `Int32` work wraps.
2. State the theorem about what the user relies on, before proving anything. "The parts add up to the total", "no row twice and none hidden", "decode (encode x) = x". Not "it equals this other definition of itself".
3. Check the statement with `reaches`, an example with values that meet every hypothesis and has an interesting result. A hypothesis that nothing meets proves everything.
4. Try it on values before proving: `#eval` in a scratch copy, or `example : ... := by decide`. A false statement is cheaper to find than to fail to prove.
5. Prove it: unfold, case split, `simp`, `omega`, `induction`. Small lemmas above the theorem. If a proof will not go through, look for an input that breaks the statement first.

`def`s are in `map` or in `helpers`. A small `main` for the bridge is a helper. A name the code uses for its type makes a counterexample readable.

## What the tool refuses

`sorry`, `admit`, `axiom`, `unsafe`, `opaque`, `implemented_by`, `extern`, `csimp`, `#eval`, `#exit`, macros, elaborators, `import Lean`, and any theorem that rests on more than `propext`, `Classical.choice` and `Quot.sound`. So `native_decide` and `bv_decide` are out, since they trust the compiler.

It prints each theorem's statement as Lean read it. Compare it with the promise, word by word. The usual faults are a hypothesis too many, and a theorem about a helper instead of what users get.

## Bridge

The proof is about the Lean functions. The bridge is what ties it to the code, by running both:

1. Make inputs: every small one, such as all lists of up to three from four ids, then a few hundred random longer ones from a fixed seed, then the awkward ones: empty, one, duplicates if the code can get them, the largest.
2. Pipe them to `"$LEAN" --run "$SPEC"`, one line each. Check that it answered every line.
3. Call the real function, or the real screen that uses it, and compare in full.

Inputs that a hypothesis rules out are for the code's caller to rule out. Say in `assumptions` who does that, and compare on them anyway when the code can receive them.

## Disproofs

For a break in the spec, `disproof` is a term or `by` block that proves `¬ (the theorem's statement)` with the broken definitions. Pick the smallest input that goes wrong:

```
"disproof": "fun h => absurd (h [⟨1, true⟩] [1] (by decide) (by decide)) (by decide)"
```

Read it as: if the statement held for every input, it would hold for this one, and it does not.
