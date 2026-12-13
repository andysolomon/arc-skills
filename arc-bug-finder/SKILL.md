---
name: arc-bug-finder
description: Finds a bug's root cause and files a ticket.
disable-model-invocation: true
---

# Bug Finder

Turn a reported defect into a filed ticket with a proven root cause. The leading word is **evidence**: no root cause without a `file:line`, no external claim without a URL. This skill never changes product code; `arc-work-issue` implements the fix.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Read the symptom.**
   - Read each screenshot with the file-read tool. Take from it the exact error text, stack trace, route, component, viewport, theme, role, environment and build, and what the correct state should be. Quote errors character for character: they are the best search key.
   - With no screenshot, ask for one, or for the exact steps, the observed result and the expected result.

   Completion: one symptom statement, "On `<route/component>`, when `<action>`, the app shows `<observed>` instead of `<expected>`."

2. **Detect the tracker.** Probe with the table in [TRACKERS.md](TRACKERS.md) rather than asking blindly. If two are plausible, ask which one is canonical for bugs. Completion: the reply names the tracker and the evidence for it.

3. **Find the root cause in the repo.**
   - Grep the error string, UI labels, route and component names. Trace component, handler, service and data layer by reading the real files.
   - Reproduce it when feasible, with a failing test or a minimal repro you don't commit.
   - Separate where it shows from where it starts. Check `git log -p --follow <file>` and `git blame -L` for the commit that introduced it.
   - List who else calls the broken code, and whether it depends on data, role or viewport.

   Completion: a root cause with a `file:line`, the reproduction steps and a confidence level. At low confidence, also the list of what is still unknown.

4. **Research the fix.** Search the exact error string, the upstream issue tracker, changelogs and the official docs for the API at fault. If a framework skill is installed for it, read that too. Completion: two or three distinct fixes with trade-offs (correctness, blast radius, effort), each external claim with its URL and version.

5. **Write the report** in the format in [BUG_FORMAT.md](BUG_FORMAT.md), with the severity it defines. Attach an implementation plan from `arc-planning-work` only when the user asks for one. Completion: every section is filled or marked unknown, and every acceptance criterion has a `Verify:` line.

6. **File it.**
   - Search open issues for the error string and route. If the bug is already filed, comment with the new findings instead of filing a duplicate.
   - File one ticket per independent defect and cross-link them.
   - Use the commands, labels, numbering and screenshot steps in [TRACKERS.md](TRACKERS.md).

   Completion: the tracker returned a URL for each new ticket or comment, and the screenshot is attached or the reply names the one manual step left.

7. **Report.** Give the URL and W-number, the labels, the root cause and recommended fix in one line each, the screenshot status, and any other bugs filed. Completion: the user can open the ticket from the reply.

## Boundaries

- Fixing a bug that is already filed belongs to `arc-work-issue`. New features belong to `arc-defining-work`.
- Read `LINEAR_API_KEY` and `GITLAB_TOKEN` from the environment. Never commit or print them, and delete temp files that hold secrets.
