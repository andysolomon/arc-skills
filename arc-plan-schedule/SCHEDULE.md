# Installing the schedule page

Read this at step 5. The generator is one TypeScript file that Node 24 runs as it is (Bun runs it too), so CI needs only `actions/setup-node`. It was first installed in arc-chalk as `scripts/redesign-schedule/` and in miniplan as `scripts/status-page/`.

## What the page computes

- **Status** from GitHub: built when the issue is closed, in review when an open pull request closes it (`Closes #<n>`), otherwise not started.
- **Days** from the size label: S 1, M 2, L 4, XL 6, the midpoints of the labels' ranges. They are estimates, never dates.
- **Bars** start when every blocker finishes, as if every ready story starts at once.
- **Longest chain**: the run of blockers with the most work left, counting built stories as done. Its first unbuilt story is the one pink bar and chip.
- **Waves**: wave 1 is every unbuilt story whose blockers are all built. A later story's wave is one more than the latest wave among its unbuilt blockers. Stories in one wave can run side by side, and a story needs only its own blockers, not the whole wave before it. Waves shift as stories merge, so never write wave numbers into issues or labels.
- **Ready** counts wave 1; the headline's "can start now" leaves out stories already in review.
- **Charts** hold whole phases, at most 12 stories each (diagram-design's Gantt budget), on one shared day axis.

## Install

1. Pick a folder, `scripts/<slug>-schedule/` (`<slug>` is a short name for the plan). Copy `<skill-dir>/assets/schedule/build.mts` and `page.html` into it.
2. Write `plan.json` from `<skill-dir>/assets/schedule/plan.example.json`: title, kicker (`project · topic`), repo, spec number, a phase name per phase, and each story's issue, phase and short label. Leave `draft` empty for now.
3. Optional: for figures only this project needs, such as a before and after process diagram, write them as `<section>`s in `extra.html` and their styles in `extra.css` in the same folder. The generator places `extra.html` before the last section and adds `extra.css` to the page's one `<style>`. Add each figure's claim line to the figure plan at the top of the folder's `page.html`.
4. Copy `<skill-dir>/assets/schedule-workflow.yml` to `.github/workflows/<slug>-schedule.yml` and replace `__TITLE__`, `__SPEC__`, `__SLUG__`, `__LABEL__` (the epic label) and `__DIR__` (the folder). Match `actions/checkout` and `actions/setup-node` to the repo's other workflows.
5. Add the folder's `page.html` to `.prettierignore`. Prettier rewrites the arc tokens, for example `--ease`, and the token check then fails.
6. Build and check:

   ```sh
   node scripts/<slug>-schedule/build.mts
   bash <arc-html-response>/scripts/lint.sh dist/<slug>-schedule/index.html
   node <arc-design>/scripts/check-tokens.mjs dist/<slug>-schedule/index.html
   python3 <diagram-design>/scripts/verify_geometry.py dist/<slug>-schedule/index.html
   ```

   Then run the repo's format, lint and typecheck on the new files. Preview at 728 px in dark and 390 px in light. For an inline render, strip the template's standalone block with `re.sub(r'/\* standalone:.*?\*/\s*body \{[^}]*\}\s*main \{[^}]*\}', '', html, flags=re.S)`.
7. Upload the first page with `npx -y postplan@0.0.6 upload <file> --new --description "<one sentence>" --json`. Put the receipt's `draftId` in `plan.json`.
8. Add `Schedule: <url>` to the spec body and to every story's context, regenerating each body from the data file with real numbers, and apply them with `gh issue edit <n> --body-file`. Confirm with a body search that every issue carries the link.
9. Commit on a branch, open the pull request, and put the build, the checks and the preview in its Testing section.
10. Add the upload key as the repository secret `POSTPLAN_API_KEY`. When the user has pointed you to a secrets source that holds it (for example the Infisical project their platform repo documents), read it there and pipe it straight into `gh secret set POSTPLAN_API_KEY -R <owner>/<name>`, so the value is never printed; report only where it came from. Otherwise ask the user to run, from their own terminal:

   ```sh
   gh secret set POSTPLAN_API_KEY -R <owner>/<name> --body "$(jq -r .apiKey ~/.postplan/credentials.json)"
   ```

   A key made only for CI can be revoked without touching theirs. Without the secret, the workflow builds the page, keeps it as an artifact and warns.
11. Merge when the repo's checks pass and the user has said to. If auto-merge is off, watch the pull request and merge it yourself. Then find the run with `gh run list --workflow <slug>-schedule.yml` and read its log for `"ok": true`. An unchanged page can come back with the same `versionNumber`.

## Later changes

A new story shows up once it is a sub-issue of the spec, listed as not placed in a phase until `plan.json` names its phase and short label. A changed size label or "blocked by" link changes the page on the next run with no file edit.
