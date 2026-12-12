---
name: arc-conventional-commits
description: Writes commit messages and sets up semantic-release.
disable-model-invocation: true
---

# Conventional Commits

Two jobs: write a commit message, or set up automated releases from those messages with [semantic-release](https://github.com/semantic-release/semantic-release).

`<skill-dir>` is this skill's folder.

## Pick the job

- **A commit message or a question about the format**, including a handoff from another skill: "Write a commit", then stop.
- **Versioning or release automation for a repo:** "Set up releases".

Completion: the job is named.

## Write a commit

```
<type>[optional scope]: <description>

[optional body]

[optional footer(s)]
```

| Prefix | Version bump | Example |
|---|---|---|
| `fix:` | PATCH (0.0.x) | `fix: prevent race condition in auth flow` |
| `feat:` | MINOR (0.x.0) | `feat(api): add pagination to /users endpoint` |
| `feat!:` | MAJOR (x.0.0) | `feat!: drop support for Node 14` |
| `BREAKING CHANGE:` footer | MAJOR (x.0.0) | any type, with `BREAKING CHANGE: <desc>` in the footer |

Types: `feat`, `fix`, `build`, `chore`, `ci`, `docs`, `style`, `refactor`, `perf`, `test`. By default only `feat` and `fix` bump the version.

For scoping rules, multi-line bodies, footer syntax and edge cases, read [references/conventional-commits-spec.md](references/conventional-commits-spec.md).

Completion: the message has one type that matches the change, and any breaking change is marked.

## Set up releases

1. **Find existing versioning tools.** Look for the files, packages and scripts listed under "Existing tools" in [references/setup.md](references/setup.md). Show the user what you found and ask whether to remove it. Completion: each tool is listed with the file that shows it, or the repo is reported clean.

2. **Remove what the user agreed to remove**, as that file says. Skip this step for a clean repo. Completion: no config, package or script from a removed tool is left, and the reply lists what went.

3. **Install semantic-release.** Follow "Install core packages" through "Add release script" in [references/setup.md](references/setup.md), with the repo's real default branch. Keep `npmPublish: false` unless the package is published to npm. If `package.json` has `workspaces` or there is a `lerna.json`, give the monorepo warning first. Completion: `.releaserc.json` parses, names the default branch, and `package.json` has a `release` script.

4. **Offer the options.** Ask about each, and add only what the user accepts:
   - commitlint and husky on every commit: "Commit enforcement" in [references/setup.md](references/setup.md).
   - PR checks, a merge gate and automated releases in CI: [references/github-workflows.md](references/github-workflows.md).
   - Branch protection for the default branch: [references/branch-protection.md](references/branch-protection.md).

   Completion: each option is added or recorded as declined.

5. **Verify.** When the repo has commits, run `npx semantic-release --dry-run --no-ci`. Completion: the dry run's output is in the reply, or the reason it couldn't run.

6. **Report.** Name the active plugins, the options added, and one example each of a PATCH, MINOR and MAJOR commit. Completion: the user can make a correct release commit from the reply.

## Boundaries

Confirm before removing existing tooling, replacing a hook or changing settings on GitHub.
