# `--update-main`

Use it only with `--ship merge`. It does no cleanup in `auto`, `pr` or dry-run mode.

**What it needs:** the default branch (detected, or given with `--base`) checked out in a separate clean worktree, and this worktree linked and clean.

**What it proves first:** there is a confirmed PR merge commit, the PR's base and head match this branch's tip, and that commit is in the default branch fetched from `origin`.

**What it does then:** `git merge --ff-only` on the default branch, then removes this worktree and its local feature branch.

It refuses a dirty default or current worktree, a primary or unrelated worktree, and an update that isn't a fast-forward. If any proof fails, it leaves the worktree and branch in place. Unrelated worktrees are left untouched, and it never force-deletes a branch.

An immediate merge also fetches the PR's base, requires it to be an ancestor of the local tip, and pins the merge to that tip.
