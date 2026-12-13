# Set up semantic-release

## Existing tools

| Tool | Files / Patterns |
|------|-----------------|
| semantic-release | `.releaserc`, `.releaserc.json`, `.releaserc.yml`, `.releaserc.yaml`, `release.config.js`, `release.config.cjs` |
| standard-version | `.versionrc`, `.versionrc.json`, `.versionrc.js` |
| changesets | `.changeset/` directory |
| lerna | `lerna.json` |
| release-please | `release-please-config.json`, `.release-please-manifest.json` |

Also read `package.json` and check:
- **devDependencies** for: `semantic-release`, `standard-version`, `@changesets/cli`, `@changesets/changelog-github`, `lerna`, `release-please`, `conventional-changelog-cli`, `np`, `publish-please`
- **scripts** for keys or values containing `version`, `release`, or `publish` (ignore `dev`, `start`, `build`)

## Remove an existing tool

For each tool the user agreed to remove:

1. Delete its config files.
2. `npm uninstall <package>` for each of its packages in devDependencies.
3. Remove its version and release scripts from `package.json`.
4. Delete `.changeset/` if changesets was there.

## Install core packages

```bash
npm install --save-dev semantic-release \
  @semantic-release/commit-analyzer \
  @semantic-release/release-notes-generator \
  @semantic-release/changelog \
  @semantic-release/npm \
  @semantic-release/github \
  @semantic-release/git \
  conventional-changelog-conventionalcommits
```

## Determine the release branch

Check the repo's default branch:
```bash
git symbolic-ref refs/remotes/origin/HEAD 2>/dev/null || git branch --show-current
```

Use the result (typically `main` or `master`) as the release branch. Confirm with the user if unsure.

## Create `.releaserc.json`

The plugin order matters — each plugin runs in sequence, and later plugins depend on earlier ones.

```json
{
  "branches": ["main"],
  "plugins": [
    ["@semantic-release/commit-analyzer", {
      "preset": "conventionalcommits"
    }],
    ["@semantic-release/release-notes-generator", {
      "preset": "conventionalcommits"
    }],
    ["@semantic-release/changelog", {
      "changelogFile": "CHANGELOG.md"
    }],
    ["@semantic-release/npm", {
      "npmPublish": false
    }],
    "@semantic-release/github",
    ["@semantic-release/git", {
      "assets": ["CHANGELOG.md", "package.json", "package-lock.json"],
      "message": "chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}"
    }]
  ]
}
```

**Adapt the config:**
- If `package.json` has `"private": true`, keep `npmPublish: false` (already the default above)
- If the package should be published to npm, set `npmPublish: true`
- Replace `"main"` in branches with the actual default branch name

## Add release script

Add to `package.json` scripts:
```json
"release": "semantic-release"
```

## Monorepos

If `package.json` contains a `workspaces` field or `lerna.json` exists, warn the user:

> This repo appears to be a monorepo. semantic-release has limited monorepo support
> out of the box. Consider looking into `semantic-release-monorepo` or
> `multi-semantic-release` for per-package versioning.

## Commit enforcement

```bash
npm install --save-dev @commitlint/cli @commitlint/config-conventional husky
npx husky init
```

Create `commitlint.config.js`:
```js
export default { extends: ['@commitlint/config-conventional'] };
```

Create the husky hook:
```bash
echo 'npx --no -- commitlint --edit $1' > .husky/commit-msg
```

If `.husky/` already exists (from a previous husky setup), do not run `npx husky init` —
just add the `commit-msg` hook file alongside any existing hooks.
