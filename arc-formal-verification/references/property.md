# Property claims

A property test generates many inputs, runs the real code on each, and checks a rule. There is no model that can disagree with the code, and no proof. A pass means no failure in the inputs that ran. Use the project's own library: fast-check (TypeScript), Hypothesis (Python), proptest (Rust), jqwik (Java), QuickCheck (Haskell).

It fits code that is pure, or nearly so, and too large to copy into Lean: a renderer, a parser, a layout, a formatter, a pricing table. The rule is short ("nothing is drawn off the canvas") and the code that keeps it is long.

## Write it

1. **State the rule about what the user gets**, and check that output: the drawn rectangles, the parsed tree, the total charged. Not a helper's return value.
2. **Generate what users write, not what is tidy.** Long unbroken words, wide and right-to-left text, empty and single items, the largest numbers, deep nesting, every variant of each option. Weight the rare shapes up. A case that needs one input in a thousand will not run.
3. **Stay inside what the code accepts.** Where the code refuses an input on purpose, such as a parser that hands deep nesting to a fallback, build inputs within that limit and write the reason in `assumptions`. Never filter failing inputs out after they are generated. That narrows the bound to make the run pass.
4. **Go through the real entry point.** Generate the source text and run it through the real parser, not a hand-built object that skips it.
5. **Fix the seed** so that a failure is the same on every machine, and read the number of runs from the environment so that a person can run more with another seed.

## Where it lives

Put the test in the project's own suite, beside its other tests, in the project's language and file types. The claim's `run` runs that file and turns the result into the contract in [claim-format.md](claim-format.md): `compared <n>` with the number of inputs, `differ <n>` and the shrunk case. Keep one copy of the properties.

Name each rule in `properties`. A known bug is a finding. The program checks that property apart, as `$FINDINGS` says, and the others still catch the breaks.

Keep each shrunk counterexample as a plain example test too, so that a fixed bug stays fixed with any seed.

## When it fails

Decide which of four is wrong, from the shrunk case:

- **the generator** makes an input the code never receives. Fix the generator, and say why the input can't happen.
- **the check** computes the expected result wrongly. Fix the check.
- **the promise** was never made. Only when the code or its docs show that.
- **the code**. That is a finding.

## Breaks

A break that is not caught means one of two things. Find which before you go on:

- **The generator never makes the input that shows it.** Widen or weight the generator, and run it again.
- **The broken line can't be reached.** Show why, take the break out, and write the reason in `assumptions`.

Count how many inputs each break needed before it failed. Set the runs to several times the largest count, so that a run of normal length still catches every break.
