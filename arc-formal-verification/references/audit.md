# Audit

Brings every claim back in line with the code, and says what the claims leave out.

1. **Run it all.** `formal.mjs verify`. Keep the output. Completion: each claim is PASS, FAIL, STALE, MODEL, FINDING or ERROR.
2. **Read the code at each anchor**, also for claims that are not stale. Hashes show that covered files did not change, not that the map was right. Look for a step the model lacks, two steps it treats as one, and a guard it has that the code lacks. Completion: each line of `map` is confirmed, with what you read.
3. **Search for code outside `covers`** that can break the promise: other writers of the same table, key or field, other callers, jobs, migrations, admin scripts. Add those files, or add a line to `notCovered`. Completion: the search and what it found are in the report.
4. **Read each property against its promise** as someone who wants it to be empty. Would it still hold if the code did nothing? Does the bridge run the code, or only read its text? Would a harmless edit, such as a renamed local, fail it? Does a hypothesis or a bound rule out the case that hurts? Completion: a new break was tried for each property that seemed weak.
5. **Try one new mistake per code file in the map**, in a copy, and run the bridge. A mistake the bridge does not catch shows a part it does not compare. Make it compare that part, then add the mistake to `breaks`. Completion: each file has a new mistake, caught.
6. **Settle each claim as one of:**
   - **in sync**: nothing to change. Sync it if it was stale.
   - **updated**: the model, map or bridge was brought in line, it passes, and it is synced.
   - **bug**: the code breaks the promise. The property stays, the finding is listed, and the report has the counterexample.
   - **blocked**: what is missing, and who has it.

   Completion: each claim has one of the four, and each synced claim passes `check`.
7. **Report** the table of claims and outcomes, then what no claim covers that should, worst first. Remove a claim only when the promise is gone, and say so. Completion: every claim from step 1 is in the table.
