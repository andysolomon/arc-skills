# Protect the default branch

Three layers. Offer each one, and add only what the user accepts.

## 1. Husky pre-commit hook

Blocks `git commit` on `main` and `master` in the terminal.

```bash
npm install --save-dev husky
npx husky init
cp <skill-dir>/scripts/pre-commit .husky/pre-commit
```

If `.husky/` already exists, skip `npx husky init` and only add the `pre-commit` file. Leave an existing `.husky/commit-msg` in place. If a `pre-commit` hook is already there, add these lines to it instead of replacing it.

## 2. Claude Code hook

Asks the user before Claude stages or commits on the default branch.

```bash
mkdir -p .claude/hooks
cp <skill-dir>/scripts/protect-main.sh .claude/hooks/protect-main.sh
chmod +x .claude/hooks/protect-main.sh
```

Then create or update `.claude/settings.json` to register the hook. If the file
already exists, merge the `hooks` key into the existing config — do not overwrite
other settings.

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": ".claude/hooks/protect-main.sh"
          }
        ]
      }
    ]
  }
}
```

## 3. GitHub branch protection

Needs admin access and changes the repo for everyone, so run it only after the user says yes.

```bash
gh api repos/{owner}/{repo}/branches/main/protection \
  -X PUT \
  -H "Accept: application/vnd.github+json" \
  -f "required_pull_request_reviews[dismiss_stale_reviews]=false" \
  -f "required_pull_request_reviews[require_code_owner_reviews]=false" \
  -F "required_pull_request_reviews[required_approving_review_count]=1" \
  -F "enforce_admins=true" \
  -f "restrictions=null" \
  -f "required_status_checks=null"
```

Replace `{owner}/{repo}` with the actual values from `gh repo view --json owner,name`.

If the repo has CI workflows (from [github-workflows.md](github-workflows.md)), enable the `Merge Gate` job as a
required status check so PRs cannot merge unless all checks pass:

```bash
gh api repos/{owner}/{repo}/branches/main/protection \
  -X PUT \
  -H "Accept: application/vnd.github+json" \
  -f "required_pull_request_reviews[dismiss_stale_reviews]=false" \
  -F "required_pull_request_reviews[required_approving_review_count]=1" \
  -F "enforce_admins=true" \
  -f "restrictions=null" \
  -f "required_status_checks[strict]=true" \
  -f "required_status_checks[contexts][]=Merge Gate"
```

Tell the user that `enforce_admins: true` binds admins too, and that Settings > Branches changes it later.
