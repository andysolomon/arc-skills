# Audit a map

A map goes stale when the app changes without it. This pass ends **clean** (everything covered, nothing to change), **changed** (proven corrections), or **blocked** (with what blocked it).

Edit only the verify skill's folder. Where the app no longer does what the map says, decide which is wrong. An intended change is drift: fix the map. A broken feature is a product bug: report it (arc-bug-finder files it) and leave the path failing.

1. **Update the tools.** When `scripts/map.mjs`, `app` or `app.mjs` differ from `<skill-dir>/assets/` and have no local edits in `git log`, copy the newer ones. A map from before `app`, with its own drive script, is rewritten in `app` commands. Completion: the files match, or the difference is stated.
2. **Run `map.mjs check`.** Fix unmapped and dead surfaces. Completion: exit 0.
3. **Test the inventory, since `check` is only as good as it is.** Open the running app and the commits since the map last changed, and look for something a user can reach that the inventory does not print. Completion: at least ten surfaces found by hand (all of them when there are fewer) are in the inventory's output, or it was fixed to print them.
4. **Read each feature against its source.** Look for behaviour with no sub-feature, ways in with no entry point, and proofs that would look the same if the feature were broken. With subagents, give each one a feature file and no edit rights; driving stays with you. Completion: every feature file has a one-line verdict.
5. **Drive every path**, look at and record each `JUDGE` path, and report. Completion: no path is left as `no result recorded`.
6. **See corrected paths fail**, as in Build step 8, for each path added or rewritten. Completion: each was seen to FAIL on a broken app and PASS on the app as it is.
7. **Report** the outcome, the corrections, product bugs, unreachable paths with what they need, and the evidence folder.
