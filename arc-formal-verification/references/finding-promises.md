# Finding the promise

Most users don't arrive with a promise. They arrive with code and a worry. Find candidates with the four questions below, rank them by harm, and let the user pick: they know what their users rely on, and you know where the code can break it.

## Four questions

1. **What would make a user angry, not just annoyed?** Look for silent loss and silent wrongness, not crashes. A crash gets reported; a wrong total in an export does not. A part the user locked that changed, a count that disagrees with the file it exports, an undo that doesn't go back, a save that says "Saved" when it isn't.
2. **What has broken more than once?** Read `git log` for fixes to the same file or function, the issues, and comments that explain a past bug, such as "must not leak into later tiers". A rule fixed twice is a rule nobody wrote down.
3. **Where is the same rule enforced in several places?** Search for the word each path checks: `locked`, `enabled`, `owner`, `deleted`, a limit that is clamped. Ten functions that each check `locked` will one day be eleven, and the new one will forget. State the rule once, over every path: "nothing changes a locked part".
4. **Which test lists examples where it means a rule?** A test that checks `blocked === false` on three fixed inputs is a rule about every input, tried three times. Those are the cheapest property tests to write.

## Phrase it

> **What must always be true**, for **every what**, because otherwise **who is hurt and how**.

- "No edit changes a locked stand or tier, for any sequence of edits including the capacity fit, because otherwise a designer's fixed decisions are overwritten without a word."
- "Undoing every edit restores the starting project, for any edits within the history limit, because otherwise a user can't get back to the design they had."

The middle part picks the tool. An order of events points to TLA+, every size of a small input to Lean or Bend, every input of large pure code to property tests. The user doesn't need to name the tool.

## Pass over

- **A break anyone would see at once**, such as a missing button or a page that won't load. Ordinary tests and the running app catch it.
- **Taste**: "the roof looks right" has no rule to check.
- **What is true by construction**, because a type, a schema or a database constraint already refuses the bad value. Name the line that refuses it.
- **What is already checked.** Look for existing models, property tests and verification folders before proposing one, and build on them rather than beside them.

## Offer the list

When the user asks what to check, give three to five candidates, each as the sentence above with the functions that can break it and the tool it points to. Rank them by harm. Say which existing checks already cover something, and which candidates you passed over and why. Then ask which one to build. Build only the one they pick.
