# Text ablation: pre-registration

Written and committed before any scored run. Question: which instruction text in this repo makes an agent's work better, by enough to pay for its place in the context window?

## Tasks

- **app**: add a "done" tick to the Foldkit app template, end to end (`app/prompt.md`). Exercises `arc-web-production`.
- **page**: turn raw incident notes and a CSV into a company-wide HTML page (`page/prompt.md`). Exercises `arc-html-response`, the most-opened skill in 720 local sessions outside this repo.

## Conditions

Three commits on one base, differing only in `.md` files under `.claude/skills/` (`run.py prepare` asserts it). Templates, lints, scripts and the short root `CLAUDE.md` are identical in all three.

- **A**: every skill doc in the repo at `d32f626`.
- **B**: one skill, the task's own, cut to judgment calls and non-obvious facts (`text-b/`), plus the case files it points to. B was written before any run and holds no advice that A lacks.
- **C**: the root `CLAUDE.md` only. No skills.

## Runs

3 replicates per condition and task, 18 in all, in shuffled order, 3 at a time. Each is a fresh clone with a single commit and no branch name, in a sandbox that hides every other copy of this text, other repos, past sessions, user instructions and publish credentials. Runner: `claude-sonnet-5-5`, default effort, no web, no subagents, 45 minutes. Sonnet is a smaller model than the one these skills usually run on, so it should need the text more: that leans against pruning.

A run is replaced only when it ended for a reason outside the work (an API error, a crash of the harness) or its transcript shows a leak. Bad work counts.

## Score, 20 points

- **Probes, 14**: `app/probe.mjs` (contract, old data, stale lists, lost replies, races, a failed save, keyboard, phone) and `page/probe.mjs` (ten facts, privacy, layout, accessibility). The app probes score 14 on a reference solution and 3 on the untouched app.
- **Judge, 6**: `gpt-6.2-sol` scores three criteria from 0 to 2, twice per artifact, averaged. It sees the request and the diff, or the page source without comments and its screenshots. It never sees a condition, a run id, a commit or a reply.

## Prune rule

For each task, compare medians of 3. Start from the smallest set, C.

1. Keep B over C only if B's median is at least 2 points higher.
2. Keep A over the winner of step 1 only if A's median is at least 2 points higher.

The loser's text is deleted. A skill needs a `SKILL.md` to install, so if C wins, the file keeps its frontmatter, the root file's lines and its case pointers.

## What the rule may delete

Only text that a task puts to work:

- app: `arc-web-production/SKILL.md`, `references/foldkit-rules.md`
- page: `arc-html-response/SKILL.md`, `figure-catalog.md`, `charts.md`, `motion.md`, `frames.md`

Text for a case neither task has (deploy, Lakebed, themes, Salesforce, a diagram drawn by a skill that isn't installed here) can't be judged by these runs. It is reported as untested and not deleted on this evidence.

## Known weaknesses

Three replicates show only large effects. One person wrote the probes and B. The page task gives two points to this repo's own lints.

## Amendments

Both made after one unscored pilot (page, A) and before any scored run.

- The decision date in the notes was already past on the day of the run, so the pilot argued about it. It is now 2026-12-18, and the probe looks for that.
- The workspace path named the experiment. It is now `~/Documents/project`.
