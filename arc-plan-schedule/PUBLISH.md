# Publishing the spec and stories

Read this at step 4, after the user approved the draft. `$R` is `owner/name`.

## 1. Labels

`gh issue create --label` fails on a label the repo lacks, and creates nothing. Create every missing one first:

```sh
gh label list -R $R --limit 100
gh label create "epic: <name>" -R $R --color 1d76db --description "<one line>"
gh label create "ready-for-agent" -R $R --color 0e8a16 --description "Specified well enough for an agent to pick up"
gh label create "priority: P0" -R $R --color b60205 --description "Must do"   # and P1, P2, size: S/M/L/XL as needed
```

## 2. The spec issue

```sh
gh issue create -R $R --title "Spec: <plan name>" --label "epic: <name>,ready-for-agent" --body-file spec.md
```

## 3. The stories, blockers first

Open stories in dependency order, so each body can name the real issue numbers of its blockers. Write bodies with placeholders such as `{SPEC}` and `{ISSUE_<n>}`, fill them as numbers come back, and assert no placeholder is left before each create. Always `--body-file`, never `--body`.

```sh
gh issue create -R $R --title "[W-000007] <title>" \
  --label "epic: <name>,priority: P0,size: M,ready-for-agent" --body-file W-000007.md
```

Save the W-ID to issue-number map to a file; the later steps and step 5 need it.

## 4. Sub-issues and "blocked by" links

Both endpoints take the issue's database `id`, not its number:

```sh
id=$(gh api repos/$R/issues/<n> --jq .id)
gh api -X POST repos/$R/issues/<spec>/sub_issues -F sub_issue_id=$id
gh api -X POST repos/$R/issues/<story>/dependencies/blocked_by -F issue_id=<blocker id>
```

## 5. The Project, when approved

```sh
gh project create --owner <owner> --title "<repo>" --format json      # note "number"
gh project link <number> --owner <owner> --repo $R
gh project item-add <number> --owner <owner> --url https://github.com/$R/issues/<n>
```

`item-add` can report a failure for an item it did add. Trust `gh project item-list`, not the exit code.

## 6. Verify

```sh
gh api repos/$R/issues/<spec> --jq .sub_issues_summary.total
gh api graphql -f query='{repository(owner:"<owner>",name:"<name>"){issues(first:100,filterBy:{labels:["epic: <name>"]}){nodes{issueDependenciesSummary{blockedBy}}}}}' \
  --jq '[.data.repository.issues.nodes[].issueDependenciesSummary.blockedBy]|add'
gh project item-list <number> --owner <owner> --limit 100 --format json --jq '.items|length'
```

The three numbers are the story count, the edge count and the story count plus one.
