# Bend claims

Bend 2 is a language with dependent types and Python-like syntax: a `law` is a theorem, and a `def` of the same name that type-checks is its proof. It compiles to C, Metal, CUDA and JavaScript. This page follows the [Bend README](https://github.com/bendlang/bend) of December 2026. `formal.mjs` neither fetches nor runs Bend, and no claim here has used it yet: the first one settles the exact commands, and this page should then be corrected.

## When to choose it over Lean

- **The code is written in Bend**, or will be, and ships through its JavaScript or C target. Then the laws are about the code that runs, and the bridge only compares the backend with Bend's own semantics.
- **The team reads Python more easily than Lean**, and the rule fits in a line.

For code that stays in TypeScript, Bend is a copy just as Lean is, and needs the same bridge. Lean is the default: `formal.mjs` pins it, refuses `sorry` and axioms itself, and prints each theorem's statement. With Bend the claim's own program must do all three.

Weigh what the README says of itself: "Bend is young", "The checker has no proof and may have bugs; `--verdict` uses a proven kernel", and the parser and translation into that kernel are not proven. Say this in `assumptions`.

## Write it

```
law add_zero:
  for x: Nat
  {Nat.add(x, 0n) == x : Nat}
```

The proof is a `def add_zero(x)` that matches on `x` and rewrites with `%` one step at a time. There are no tactics and no proof search, so the proofs are written out in full. Everything is annotated; recursion must terminate.

- Copy the function's shape, as [lean.md](lean.md) says. `F32` is axiomatic: nothing about floating point can be proven, so a rule about JavaScript numbers needs integers in the model and the range in `assumptions`.
- State the law about what the user relies on, and try it on values before proving it.

## Run it as a command claim

The claim's program, in `run`, does three things and stops at the first that fails:

1. **Refuses what turns the check off**: `@unsafe` and a `def` whose name ends in `?`. Exit 2 with the line, which `formal.mjs` reports as an error.
2. **Checks the laws** with the proven kernel (`--verdict`). A law that does not check prints `differ 1` and the checker's message, so that a break in the `.bend` file counts as caught.
3. **Compares the Bend function with the real code** on generated inputs, through the JavaScript target, as [lean.md](lean.md) describes for a bridge, and prints `compared <n>`.

Pin the Bend version in `needs`, since `setup` does not fetch it, and name it in the report: "proved by Bend 2's `--verdict` kernel, version …".

A break in the `.bend` file must change the function the law is about, so that the law is false. A proof that merely stops checking shows nothing. Bend has no disproof step like Lean's, so read the checker's message to see that the law failed, not the proof's syntax.
