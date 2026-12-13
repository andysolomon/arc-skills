---
name: arc-prd-to-issues
description: Splits a PRD into GitHub issues.
disable-model-invocation: true
---
# Arc PRD to Issues

Convert a PRD into GitHub issues. The leading word is **tracer-bullet**: each issue is a narrow, end-to-end vertical slice, not a horizontal layer.

For slice rules and the review list, load [SLICE_FORMAT.md](SLICE_FORMAT.md); issue bodies follow [STORY_FORMAT.md](../arc-creating-user-stories/STORY_FORMAT.md), which SLICE_FORMAT.md extends. For GitHub creation commands, load [GITHUB_CREATION.md](GITHUB_CREATION.md) after the user approves the slice breakdown.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Locate the PRD.**
   - Use an explicit issue number, URL, file path, or pasted PRD.
   - If missing, ask for the PRD source.
   - Fetch GitHub PRDs with comments when relevant.

   Completion criterion: the PRD content is available, or the run stops with a source request.

2. **Explore current code where useful.**
   - Read enough repo structure and existing implementation to avoid impossible or duplicate slices.
   - Keep this lightweight when the PRD is greenfield.

   Completion criterion: slices reflect current repo reality or state that repo context is unknown.

3. **Draft tracer-bullet slices.**
   - Each slice cuts through all needed layers and is independently verifiable.
   - Mark each slice AFK or HITL.
   - Identify blockers/dependencies and PRD user stories covered.
   - Give each slice a `W-` ID, a job story, and acceptance criteria with a `Verify:` line each, per [STORY_FORMAT.md](../arc-creating-user-stories/STORY_FORMAT.md).

   Completion criterion: every PRD requirement is assigned to at least one slice or explicitly deferred/out of scope.

4. **Quiz the user before issue creation.**
   - Present numbered slices with title, type, blockers, user stories covered, and acceptance criteria.
   - Ask whether granularity, dependencies, and HITL/AFK labels are correct.
   - Iterate until approved.

   Completion criterion: the user approves the breakdown, or no GitHub issues are created.

5. **Create GitHub issues in dependency order.**
   - Create blockers first so dependent issues can reference real issue numbers.
   - Do not close or modify the parent PRD issue.
   - Include `Closes #<number>` guidance for later PRs, not during issue creation.

   Completion criterion: every approved slice has a GitHub issue or an exact GitHub/tooling blocker is reported.

## Boundaries

- Use `arc-planning-work` when the output is an implementation plan for an existing PRD/issue, not new GitHub issues.
- Use `arc-defining-work` when the user has not chosen a destination or may want Agile Accelerator.
- Use `arc-creating-user-stories` for general story-backlog creation not driven by PRD tracer-bullet slicing, or to rewrite slices someone already drafted; its `STORY_FORMAT.md` is the shared body format this skill uses.
