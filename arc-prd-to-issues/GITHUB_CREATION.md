# GitHub Creation Reference

Load this only after the user approves the slice breakdown.

## Fetch PRD issue

```bash
gh issue view <number> --comments --json title,body,comments,labels
```

## Create slice issues

Create issues in dependency order.

Use temp files and `--body-file` for markdown bodies.

```bash
cat > /tmp/prd-slice-W-000001.md << 'ISSUE_EOF'
## User Story
**ID:** W-000001

When [situation], I want [motivation], so that [outcome].

## Acceptance Criteria

- [ ] [Observable outcome]
  - Verify: [test command, CLI check, or manual observation]

## Context
...

## Parent
#<prd-issue-number>

## Blocked by
None, can start immediately

## User stories addressed
- PRD story 1
ISSUE_EOF

gh issue create \
  --title "[W-000001] Short title" \
  --label "from-prd" \
  --label "AFK" \
  --body-file /tmp/prd-slice-W-000001.md
```

Create labels that don't exist yet (`gh label create "AFK" ... || true`), and add any triage label the repo already uses.

## Parent PRD

Do not close or modify the parent PRD issue unless the user explicitly asks.

## PR convention

When implementing later, PR bodies should include:

```text
Closes #<slice-issue-number>
```

For PRs that implement multiple slices, include multiple `Closes` lines.
