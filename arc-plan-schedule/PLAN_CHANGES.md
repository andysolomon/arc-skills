# Applying a new version of the plan

Read this at step 6, when the user says the plan has a new version.

1. Fetch the new version and save its text the same way as the first: `python3 -I <skill-dir>/tools/plan-text.py <page.html> > plan-v<N>.txt`. If the earlier text is gone, rebuild it from the review page's spec or ask for the old link.
2. Run `diff plan-v<old>.txt plan-v<N>.txt`. Sort every changed hunk into one kind:
   - **Already reflected**: the repo or an earlier edit already covers it, such as a fix that landed before the new version was written.
   - **Changes a criterion**: edit that story's criteria and `Verify:` lines.
   - **New work**: a new story. It gets the next W-ID, its blockers, a sub-issue link, "blocked by" links and a `plan.json` entry.
   - **Dropped work**: ask before closing the story as not planned, and say why in a comment.
   - **Wording only**: no issue change.
3. Re-check the spec's problem statement against the new text. It describes the product as it is now, not a review of the plan.
4. Edit the data file, regenerate the bodies with real issue numbers, and apply only the changed ones with `gh issue edit <n> --body-file`. Run the repo's copy check on each.
5. Add a "Version <N> changed" table to the review page, listing each hunk and the issue it changed, and upload it to the same Postplan draft with `--draft <id>`.

Completion: every hunk has a kind and an outcome, and every edited issue appears in the table.
