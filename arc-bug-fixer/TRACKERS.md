# Trackers

Commands for reading the ticket, closing it from the PR and updating it. Detect the tracker from `git remote -v`, `gh auth status`, `.gitlab-ci.yml` or `glab auth status`, and `LINEAR_API_KEY` or a Linear MCP server; ask when two are plausible.

| Tracker | Read the ticket | Close it from the PR | State after the PR opens |
|---|---|---|---|
| GitHub | `gh issue view <number> --comments` (body and plan comments) | `Fixes #<n>` or `Closes #<n>` in the PR body | closes on merge, or move it on the project board |
| GitLab | `glab issue view <iid>` or `GET /projects/:id/issues/:iid` | `Closes #<iid>` in the MR body | closes on merge |
| Linear | Linear MCP, or the GraphQL `issue` query by identifier | the issue identifier (such as `WSM-000079`) in the PR title or branch | In Review, then Done |

## Work a backlog

1. List open bugs (`gh issue list --label type:bug --state open`, or the GitLab or Linear equivalent) and sort them by severity, S1 first, then priority. Completion: the ordered list is in the reply.
2. Fix them one ticket and one PR at a time. Independent bugs in different files can go to `arc-parallel-implement`; bugs that depend on each other or share files stay in sequence. Completion: each ticket has its own PR, or the reason it has none.
