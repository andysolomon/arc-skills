# Trackers

How to detect the tracker, file the bug and attach the screenshot.

## Detect

| Check | Command / signal | Implies |
|-------|------------------|---------|
| Git remote host | `git remote -v` → `github.com` / `gitlab.com` / self-hosted GitLab | GitHub or GitLab |
| GitHub CLI ready | `gh auth status` and `.github/` present | **GitHub Issues** |
| GitLab signals | `.gitlab-ci.yml`, `glab auth status`, `gitlab.*` remote | **GitLab Issues** |
| Linear signals | `LINEAR_API_KEY` set, `.linear`, W-number titles, Linear MCP available | **Linear** |
| Existing ticket numbering | grep recent commits/PRs for `W-######`, `#\d+`, `[A-Z]+-\d+` | matches active tracker |

## Number and labels

Take the next `W-######` from the tracker's existing titles (highest + 1), in whatever convention the repo already uses (such as `WSM-######`). Never reuse a number.

Labels in every tracker: `type:bug`, `severity:S1|S2|S3|S4`, `priority:P0|P1|P2` and `area:<subsystem>`.

## GitHub Issues

```bash
# ensure labels exist (idempotent)
gh label create "type:bug" --color B60205 2>/dev/null || true
gh label create "severity:S2" --color D93F0B 2>/dev/null || true

# write body to a temp file, then create
gh issue create \
  --title "[W-XXXXXX] BUG: <short symptom>" \
  --body-file /tmp/bug-W-XXXXXX.md \
  --label "type:bug,severity:S2,priority:P1"
```

## GitLab Issues (`glab`)

```bash
# labels are created on first use; comma-separated
glab issue create \
  --title "[W-XXXXXX] BUG: <short symptom>" \
  --description "$(cat /tmp/bug-W-XXXXXX.md)" \
  --label "type::bug,severity::S2,priority::P1"
```

If `glab` is unavailable, use the REST API:
`POST /projects/:id/issues` with `PRIVATE-TOKEN: $GITLAB_TOKEN`.

## Linear

Follow `../arc-linear-issue-creator/SKILL.md` for the team, project, labels, W-number and the `issueCreate` mutation. Use the team's bug label or state.

## Attach the screenshot

Save the pasted image to a local temp path first, so it can be read, named and uploaded.

- **GitHub:** the `gh` CLI cannot upload inline images. Options, in order of
  preference:
  1. Commit the image under `docs/bugs/W-XXXXXX-<slug>.png` on a branch and
     reference it in the body with a relative or raw URL.
  2. Upload via `gh api` to the repo and embed the returned `user-attachments` URL.
  3. If neither is appropriate, file the issue, then tell the user the one drag-and-drop
     step to attach it in the web UI, and include a placeholder line in the body.
- **GitLab:** upload first, then embed the returned markdown:
  `POST /projects/:id/uploads` (multipart) → returns `{ "markdown": "![file](/uploads/..)" }`
  — paste that markdown into the description. Or drag-drop in the UI as a fallback.
- **Linear:** request an upload URL via the `fileUpload` mutation, PUT the bytes to
  the signed URL, then reference the asset URL in the issue description markdown.
