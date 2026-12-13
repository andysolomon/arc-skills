---
name: arc-linear-issue-creator
description: Creates Linear issues in bulk.
disable-model-invocation: true
---

# Linear Issue Creator

Create a batch of Linear issues from stories through the GraphQL API. The leading word is **sequenced**: every issue has the next free W-number, its labels and valid dependencies.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

Queries, mutations, a Python loop, curl and troubleshooting are in [LINEAR_API.md](LINEAR_API.md). Read it before step 1.

## Steps

1. **Resolve the context.**
   - Always ask for the team key (such as `ARC`). The project name is optional; if it doesn't exist, tell the user to create it in Linear first.
   - Read `LINEAR_API_KEY` from the environment. If it is missing, ask the user to set it.
   - Query the team ID, project ID, existing labels and the highest `W-\d{6}` in issue titles.

   Completion: you have the team ID, the label IDs that exist and the next W-number, plus the project ID when one was named.

2. **Write the stories.** Use the title and body format in `../arc-creating-user-stories/STORY_FORMAT.md`. When the source is a PRD, slice it by `arc-prd-to-issues` first. After the `## Context` text, add:

   ```markdown
   **Type:** AFK | HITL
   **Dependencies:** W-XXXXXX, W-XXXXXX
   **Branch:** `feat/W-XXXXXX-short-name` | `fix/W-XXXXXX-short-name`
   ```

   `AFK` means an agent can finish it alone. `HITL` means a person has to act (keys, accounts, manual config).

   Completion: every story has a title, acceptance criteria with `Verify:` lines, a type and a branch, and every dependency is a W-number in this batch or the tracker.

3. **Create the missing labels.** Each issue gets three: `epic:<name>`, `priority:P0|P1|P2` and `size:S|M|L|XL`. Skip labels that exist. Completion: every label the batch needs has an ID.

4. **Create the issues.**
   - Show the user the list and get a yes before the first mutation, unless they already approved it.
   - Query the highest W-number again, then create the issues one at a time, in order, with a 500 ms pause after every five.
   - If one fails, log it and carry on.

   Completion: a table lists the W-number, Linear identifier and URL of each issue, with any failure named.

5. **Sync the local files**, when the project has them. In `progress.txt`, one line per story: `[ ] W-000001 (ARC-11) Short title`, with `[HITL]` at the end when it applies. In `IMPLEMENTATION_PLAN.md`, put the Linear range in each phase heading and the identifier on each story line. Completion: each created issue appears in both files, or the reply says the project has neither.

6. **Verify in Linear.** Read the issues back. Completion: each is in the right project with its three labels, no W-number is used twice, and every dependency exists.

## Boundaries

- Triage, sprint planning and status changes on existing issues go through the Linear MCP server.
- GitHub Issues belong to `arc-creating-user-stories`. Agile Accelerator belongs to `arc-defining-work`.
- Never commit the API key or write it to a tracked file.
