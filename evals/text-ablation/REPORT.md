# Which text earns its context window?

On the two tasks tested, none of it did. Agents with a short root file and this repo's lints did as well as agents with every skill installed. The text that lost has been deleted. The rest is untested, and kept unless noted below.

Plan and prune rule, committed before the scored runs: [PREREGISTRATION.md](PREREGISTRATION.md). Raw numbers: [results/](results/).

## Scorecard

18 runs, 3 per cell. Scores are out of 20: 14 from automated probes, 6 from a blinded judge on another vendor's model. Conditions: A is every skill, B is the task's own skill cut to its judgment calls, C is the root file only.

| Task | Set | Scores | Median | Skill text opened | Cost | Minutes |
|---|---|---|---|---|---|---|
| App feature | A | 18.0, 18.25, 18.0 | 18.0 | 17.0 KB | $0.76 | 4.6 |
| | B | 18.0, 18.0, 18.0 | 18.0 | 2.9 KB | $0.78 | 8.4 |
| | C | 18.0, 18.0, 18.0 | 18.0 | 0 | $0.74 | 5.5 |
| HTML page | A | 18.25, 18.5, 18.0 | 18.25 | 34.9 KB | $0.41 | 1.5 |
| | B | 17.0, 17.0, 19.0 | 17.0 | 3.1 KB | $0.26 | 1.1 |
| | C | 16.5, 17.5, 18.0 | 17.5 | 0 | $0.28 | 1.0 |

The rule keeps a larger set only when its median is at least 2 points higher. The largest gap was 0.75, so C wins both tasks.

**The page probes had flaws.** They missed facts split across elements, "0.3 s" for 0.31 s, and other ways to say "unconfirmed". One check also read a file that only A had. The table keeps the scores as registered. With the probes fixed, the page medians are A 18.25, B 18.0, C 18.0, and the decision is the same.

**Confirmation.** After pruning, three more runs per task used the skills as they now ship, with the fixed probes only (14 points) and no judge. App: 14, 14, 14. Page: 13.5, 14, 13.5, against a median of 13.5 for A with the same probes. Both half-point misses are the probe's: each page states the fact in words it didn't expect. Every chart had a name.

## Transcript audit

- No leaks: no run read another condition's text, the probes or an earlier session. No run was replaced.
- With all 183 skill docs available, the six A runs opened 8 between them: `arc-web-production` (`SKILL.md`, `foldkit-rules.md`, `deploy.md`), `andrew-mode/SKILL.md`, and `arc-html-response` (`SKILL.md`, `figure-catalog.md`, `charts.md`, `decisions.md`).
- The descriptions of all 46 skills sat in the system prompt of every A run, used or not.

## Where text helped, and where it hurt

- **Helped:** a chart with a name a screen reader can use. A did it in 3 of 3 runs, B in 2, C in 1. `lint.sh` now fails a chart without one, so the sentence isn't needed.
- **Hurt:** the full page skill cost about 45% more and took about 50% longer for less than a point. The judge also marked down its status jargon ("NOT_RUN") on a page meant for the whole company.
- **Made no difference:** all nine app runs passed every probe, and all nine have the same gap. If a save times out and the user tries again, the older save can land last and win. The template has no write that updates a row, so there is nothing to check yet. Any app that adds one needs a version number on the write.

## What was deleted

| Text | Before | After | Why |
|---|---|---|---|
| `arc-html-response/SKILL.md` | 22.3 KB | 2.4 KB | Failed the rule |
| `figure-catalog.md`, `charts.md`, `motion.md`, `frames.md` | 16.0 KB | 0 | Failed the rule |
| `arc-web-production/SKILL.md` | 10.3 KB | 1.9 KB | Failed the rule |
| `foldkit-rules.md` | 10.4 KB | 0 | Failed the rule |
| `README.md` | 25.9 KB | 3.9 KB | Restated the skills |
| Two `tests/fresh-agent.md`, `docs/archive/` | | 0 | Old test notes and finished plans |

All docs together went from 1,075 KB to 972 KB. The two skills keep their frontmatter, their commands and pointers to the case files.

## What replaced it

| Rule that used to be prose | Check | Runs in |
|---|---|---|
| Pure model and update, past-tense Messages, relative URLs, every Command tested | `template/scripts/check-program.mjs` | `npm run check` |
| The mock API and the Worker behave the same | `template/test/api.test.ts` | `npm test` |
| No sideways scroll, clipped text, weak contrast or tiny text, at three widths, light and dark | `arc-html-response/scripts/check-layout.mjs` | CI, and per page |
| Named charts, safe external links, no placeholder title or relative dates | `arc-html-response/scripts/lint.sh` | CI, and per page |
| Links, paths and skill names resolve, version pins match, nothing said twice, a byte budget that only goes down | `scripts/check-text.mjs` | CI |

Each new check has a test that breaks something on purpose and expects the check to notice.

## Inventory

[results/inventory.csv](results/inventory.csv) lists each doc with its size before and now, its claims by class, and the number of sessions that opened it. A small model sorted 9,203 claims:

| Class | Claims |
|---|---|
| Restates code or types | 2,552 |
| Mechanically enforceable | 1,657 |
| Judgment call | 1,908 |
| Workflow step | 1,661 |
| External fact | 1,425 |

It agreed with a blind hand reading on 31 of 48 sampled claims (65%). That is good enough for a map and not for deletion, so nothing was deleted on these labels. Most of the 1,657 enforceable claims are still prose.

## Never opened

In 720 local sessions outside this repo, 109 of the 190 docs were never opened (567 KB). Sessions on other machines weren't counted.

Eleven whole skills were among them. The prune rule doesn't cover skills the tasks never use, so the repo's owner decided:

- **Deleted, after over a month without use:** `arc-gitlab-glab`, `arc-contract-review`, `arc-bug-fixer`, `arc-webgl-performance`, `arc-linear-issue-creator`, `arc-ideabrowser-openclaw-flow`, `arc-implementation-plan-progress`, `arc-project-deploy-portfolio-sync`. `arc-planning-work` still needed `arc-implementation-plan-progress`'s file contract and two scripts, so they moved there. That took the docs to 858 KB.
- **Kept, because they are days old:** `arc-feature-map`, `arc-formal-verification`, `arc-verification`.

## Limits

- **The app task was too easy.** Every run hit the top of the probes, so it shows the text wasn't needed there, not that it never helps.
- **Three runs per cell** only show large effects.
- **The lints were already in place** for every condition. This tests text on top of checks, not text alone.
- **One author** wrote the tasks, the probes and condition B.
- **One runner**, `claude-sonnet-5-5`. Others may lean on the text more or less.
- **Some deleted text was never put to work.** `motion.md`, `frames.md` and the parts of `foldkit-rules.md` on Mounts were inside the registered set, but no run needed them. `git show d32f626:<path>` brings any of it back.
- **Skills started by themselves in these runs.** They have since become manual-only (#52), so their descriptions no longer sit in every prompt and an agent opens one only when the user names it.

## Run it again

`python3 run.py prepare | run | grade | audit | report | confirm`, from this folder. Workspaces go to `~/.cache/arc-ablation` (about 12 GB; safe to delete after). The raw transcripts from this round were deleted; the scores in `results/` are what remains.
