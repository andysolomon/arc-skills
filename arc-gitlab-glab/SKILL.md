---
name: arc-gitlab-glab
description: Runs GitLab merge requests and CI with glab.
disable-model-invocation: true
license: Proprietary — internal use
compatibility: Requires the glab CLI (authenticated) and git. GitLab SaaS or self-managed. Some steps assume GitLab shared runners.
metadata:
  author: andysolomon
  version: "1.0"
  source: "Extracted from gitlab.com/andysolomon/sf-todo + sf-platform-enablement (canvaser)"
allowed-tools: Bash(glab:*) Bash(git:*) Read
---

# GitLab delivery with glab + CI/CD

Run GitLab from the terminal with `glab`, and build `.gitlab-ci.yml` pipelines that stay maintainable. The leading word is **gated**: every change reaches `main` through a merge request with a passing pipeline.

| Read | When |
|---|---|
| [references/glab-cli.md](references/glab-cli.md) | before running `glab`: commands, and `glab api` recipes for protected branches, merge settings, variables and schedules |
| [references/ci-architecture.md](references/ci-architecture.md) | before writing or changing `.gitlab-ci.yml`: templates, `rules:`, dotenv artifacts, `needs:`, Kaniko |
| [references/gotchas.md](references/gotchas.md) | before debugging a pipeline, or when a variable or protected ref is involved |

## Steps

1. **Confirm the account.** Run `glab auth status` and `glab api user`. Completion: the reply names the account and host.

2. **Name the job and what it changes.** Creating a project, pushing, merging, setting a variable and changing protection are hard to undo: get the user's yes before each, unless they already asked for it. Completion: each outward action is approved or left out.

3. **Protect `main`, for a new project.** GitLab protects it at creation with push allowed for Maintainers, and a POST on a protected branch errors, so delete and create again:

   ```bash
   PID="group%2Fmy-project"   # URL-encoded path, / becomes %2F
   glab api -X DELETE "projects/$PID/protected_branches/main"
   glab api -X POST   "projects/$PID/protected_branches?name=main&push_access_level=0&merge_access_level=40"
   glab api -X PUT    "projects/$PID?only_allow_merge_if_pipeline_succeeds=true&merge_method=merge&remove_source_branch_after_merge=true"
   ```

   Completion: reading the branch back shows push "No one" and merge "Maintainers".

4. **Design the pipeline before the YAML.** Decide the stages, which jobs cost money or touch production, what gates each kind of change, and where secrets are needed. Then apply these:
   - Shared jobs are hidden (`.name`), pulled in with `include:` and used with `extends:`. Pin a cross-project `ref:` to a tag.
   - Costly jobs run on `rules: changes:`. One job runs on every MR, or a docs-only MR can never merge.
   - Normal jobs skip `$CI_PIPELINE_SOURCE == "schedule"`; drift and backup jobs run only on it.
   - Values pass between jobs as `artifacts: reports: dotenv:`.
   - The production job is `when: manual` with `allow_failure: false`.

   Start from [the consumer pipeline](assets/gitlab-ci.starter.yml), [the reusable template](assets/reusable-pipeline.template.yml) and [the MR template](assets/merge_request_template.md). Completion: each job has a stage, a rule for when it runs and the secrets it needs.

5. **Set the variables.**
   - Masking rejects URLs, PEM keys and other charsets. Store them base64 encoded as `NAME_B64` and decode at the point of use, without logging.
   - A protected variable reaches only protected refs. A secret that an MR pipeline needs is masked and unprotected; production secrets stay protected.
   - A `hotfix/*` job that deploys needs the `hotfix/*` pattern protected too. Then retry the job; no new push is needed.

   Completion: each secret is masked, and each job that uses it runs on a ref that receives it.

6. **Prove it on a real MR.** Run `glab ci lint` for syntax; it can't resolve a local `include:` that isn't pushed. Push a feature branch, plant one failure, and read the pipeline. Completion: the pipeline went red on the planted failure and green without it, with both URLs in the reply.
