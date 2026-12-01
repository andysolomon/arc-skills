---
name: arc-plan-schedule
description: Turns a written plan (a Postplan page, PRD or plan doc) into a GitHub spec issue, tracer-bullet stories joined by native "blocked by" links, and a schedule page with Gantt charts and the waves of stories that can run in parallel, which a workflow rebuilds after every merged pull request. Use when asked to break a plan into stories or tickets and track them, to draw a Gantt of the work or show what can be worked on in parallel, to put stories already filed under a spec or PRD on a schedule, to keep a plan's schedule current as pull requests merge, or to apply a new version of a plan to issues already filed. Not for a single story or bug (arc-creating-user-stories, arc-bug-finder), for planning how to build one issue (arc-planning-work), or for deciding what the plan should be.
---

# Plan schedule

Take a plan from prose to tracked work: a spec, tracer-bullet stories, and a schedule page that answers "what is built, what can start now, and what can run side by side". GitHub is the source of truth; the page is rebuilt from it.

`<skill-dir>` is this skill's folder.

## Steps

1. **Read the plan and the repo.** Fetch the plan and save its text with `python3 -I <skill-dir>/tools/plan-text.py <page.html> > plan-v<N>.txt` in the scratchpad; step 6 diffs these files. Read the repo's glossary, ADRs, agent rules and recent commits. Work the repo already shows done (a merged PR, a landed fix) gets no story. When the stories are already filed (for example by `arc-prd-to-issues`), skip steps 2 and 3: do sections 4 and 6 of [PUBLISH.md](PUBLISH.md) to make each story a sub-issue of the spec or PRD and turn its "Blocked by" list into native links, then go to step 5. Completion: every claim in the plan is marked "done in <commit or PR>" or "to build", or every filed story is a sub-issue with its blockers linked.
2. **Draft the spec and the stories from one data file.** The spec follows the to-spec template: problem, solution, a long numbered list of user stories, implementation decisions, testing decisions, out of scope, further notes. Stories follow `arc-creating-user-stories`'s STORY_FORMAT.md: W-IDs continuing from the tracker's highest, a job story, one `Verify:` per criterion, a size label and a priority. Each story is a tracer bullet, one pull request through every layer, with a phase and the stories that block it. Test through the highest seam the repo has, ideally one. Keep stories in one data file that generates both the issue bodies and the review page, so they cannot drift. Completion: every story has all of the above, the blocking edges have no cycle, and the repo's copy check passes on every body.
3. **Show the draft and get approval.** Build an `arc-html-response` page: the waves of parallel work and the longest chain as the hero, the test seam, the story table, criteria and spec behind `details`, and what publishing will create. Publish it to Postplan, then ask through the question dialog: is the seam right, is the granularity right, should a GitHub Project be created. Nothing goes to GitHub before the answers. Completion: the user answered, and the answers are acted on in the same turn.
4. **Publish to GitHub.** Read [PUBLISH.md](PUBLISH.md) and follow it. Completion: the API reports as many sub-issues on the spec as there are stories, the "blocked by" count equals the number of edges in the data file, and every issue is in the Project when one was approved.
5. **Install the schedule.** Read [SCHEDULE.md](SCHEDULE.md) and follow it: copy the generator, upload the first page, put its link in the spec and every story, and open a pull request with the workflow. Completion: the pull request is merged, and the workflow's first run succeeded with a Postplan receipt that says `"ok": true`.
6. **Apply a new version of the plan.** When the user says the plan changed, read [PLAN_CHANGES.md](PLAN_CHANGES.md) and follow it. Completion: every changed line in the diff maps to an issue edit, a new or closed story, or a stated reason for no change, and the review page lists the edits.

## Rules

- Confirm before any mutation the user has not approved: labels, issues, Projects, pull requests, merges.
- Copy a credential into a GitHub secret only from a secrets source the user has pointed you to (for example their Infisical project), piping it straight into `gh secret set` so the value is never printed. Otherwise give the user the one command to run.
- Building the stories is not this skill. The page's wave 1 is the work that can start now: hand it to `arc-parallel-implement`, or one story to `arc-work-issue`, starting with the pink chip on the longest chain.
- Every page follows `arc-html-response`; every sentence follows the repo's copy rules when it has them.
- The reply links the review page, the spec issue, the schedule page and any pull request, and says what is unverified.
