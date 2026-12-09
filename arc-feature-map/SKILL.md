---
name: arc-feature-map
description: Builds, uses and audits runtime verification for an app - a feature map (a sitemap of every feature that says what exists, how users reach it and what proves it works) plus an `app` CLI that drives the real app (aria-click, snapshot, screenshot, expect) - so an agent can check its own work and keep evidence. Use when asked for a feature map, a feature sitemap or inventory, runtime verification, a CLI for an agent to drive an app, or a verification skill for an app; to prove a change works in the running app; to find which features a change touches; or to bring a stale map back in line. Not for unit tests or CI setup, model checking or proofs (arc-formal-verification), a map of code or architecture (arc-system-architecture), a marketing sitemap or sitemap.xml, or finding the cause of one bug (arc-bug-finder).
---

# Feature map

Runtime verification has two halves, and together they let an agent check its own work:

- The **feature map** says what features exist, how users reach each one, and what proves it works. It is the app's sitemap for verification.
- The **`app` CLI** drives the real app one step at a time, as a user would: `app aria-click --accessible-name "Settings"`, `app snapshot`, `app screenshot proof.png`. It runs a real Chromium through Playwright, headless unless you ask for a window.

The map is written in the CLI's commands, so it can be run as it stands, and the two cannot drift apart. Both live in the app's repo, in a `verify-<app>` skill.

A **path** is `<feature>/<sub-feature>@<entry-point>`. Paths are the unit of everything: one bullet of `app` commands drives one, one folder of evidence proves one, one line reports one.

`<skill-dir>` is this skill's folder. [example/](example/) is a finished verify skill for a small web app. Read it once before building: copy its shape, not its selectors.

## Pick the mode

Look for a verify skill: `verify-*` under `.agents/skills/`, `.claude/skills/` or `.cursor/skills/`.

- **None, or one without a map:** Build. Carry over what an existing one knows about launching the app, its controls and its traps.
- **A map, and a change to prove:** Verify.
- **A map, and a request to check, refresh or extend it:** read [references/audit.md](references/audit.md) and follow it.

Completion: the mode, and the verify skill's folder, are stated.

## Build

1. **Interview the repo.** Find, by reading and running: the surfaces users touch, how the app starts from empty data, how an agent can drive it, what can be observed, and whether two instances can run side by side. Read [references/drive.md](references/drive.md) for the recipe for each kind of surface. Ask the user only what you cannot observe, such as a login. Completion: the app was started and one action was taken on it by hand. If it will not start, fix that or stop and report it.
2. **Lay out the skill.** Make `.agents/skills/verify-<app>/` with `features/` and `scripts/`, and link it for Claude Code: `mkdir -p .claude/skills && ln -s ../../.agents/skills/verify-<app> .claude/skills/verify-<app>`. Where the repo already keeps its own project skills in another folder, use that one, but not a folder of skills it publishes. When `git check-ignore` says the folder is ignored, the map will not travel with the repo: leave `.gitignore` alone and say in the report that committing it takes `git add -f`. The app must be in a git repository. Copy everything in `<skill-dir>/assets/` into `scripts/`: `map.mjs`, `app` and `app.mjs`. Don't edit the copies: what is particular to this app goes in `app.config.mjs`, or in another executable beside them. A monorepo gets one verify skill per app. Completion: `node scripts/map.mjs check` runs and lists what is missing.
3. **Get the CLI driving the app.** Write `scripts/app.config.mjs`: how the app starts on free ports, its URL, what is on a usable page, and what doctor checks. A browser app also needs `app setup` once. Then walk the app by hand with it: `app start`, `app open`, `app snapshot`, `app aria-click`, `app expect`, `app stop`. A surface `app` has no commands for (a terminal UI, a phone) gets an executable of the same shape beside it, as [references/drive.md](references/drive.md) says. Completion: you did one thing a user does and saw its result through the CLI alone, in two sessions side by side, and `app stop` left nothing running.
4. **Write the inventory before the map.** `scripts/inventory` is an executable that prints every surface a user can touch, one per line (`page /settings`, `button Add`, `cmd notes create`, `api POST /api/notes`). It reads the app's source or the running app, never the map. Completion: you opened the app, listed ten surfaces by hand (all of them when there are fewer), and the inventory printed each one.
5. **Write the map.** One file per feature in the format of [references/map-format.md](references/map-format.md), which you read now. Group surfaces into features by what the user wants done, not by screen or by file. Include the states a user meets when things go wrong. Try each path's commands by hand as you write it; `app snapshot` gives you the names to use. Don't claim a surface that no path uses; `check` prints `THIN` where that looks likely. A surface you leave out goes under `Not mapped` with its reason. For an app too big to finish now, map the riskiest features first and list the rest as `because not yet mapped`, where a `*` in the name stands for many. Completion: `map.mjs sync` then `map.mjs check` exits 0. Any `INCOMPLETE` or `THIN` line goes in your report.
6. **Write the skill's `SKILL.md`** from [example/SKILL.example.md](example/SKILL.example.md): Launch, Doctor, Drive, Evidence, Cleanup and Limits, with each command as it is typed. Completion: every command in the new `SKILL.md` was run as written in a fresh copy of the repo with nothing installed or built (`git clone . <dir>`, plus the new skill folder).
7. **Drive the map.** `RUN=$(node scripts/map.mjs start)`, `map.mjs drive "$RUN"`, look at and record each `JUDGE` path, then `map.mjs report "$RUN"`. Read a few transcripts and screenshots, so you know they show what the proofs say. Find out whether each failure is the drive, the map or the app: `app trace` reads a failed path's trace, and `app explore` looks into a running page (see [references/drive.md](references/drive.md)). Read each `errors.txt` too: it is what went wrong in the page while the path passed, and it goes in the report. Fix the first two, and drive everything again at the end: changing a script in the skill turns earlier passes into NOT_RUN. Report the third, and never weaken a path to make it pass. When the app's help, its docs and its behaviour disagree, the path states what the app itself tells the user, and the report names the disagreement. Completion: every path is PASS, FAIL or NOT_RUN with a reason, and after cleanup nothing you started is running and the evidence is still there.
8. **See it fail.** Use a second run (`map.mjs start`), so a deliberate FAIL does not replace a real PASS. For one path in each feature, break the app in a way a user would notice, rebuild, drive the path, see FAIL, and undo the break. The drive must say `at proof:`, and you quote that line. A failure at an action, or a NOT_RUN, does not count. A path that still passes proves nothing: rewrite it. Completion: each feature has one path seen to fail on its proof, and `map.mjs report` on the first run still exits as it did, which shows the app is back as it was.
9. **Report** as below.

## Verify

1. **Scope it.** From the diff, list the features whose entry points, states or data the change can reach, including features that read what this one writes. Every path of each of those features is in scope. Completion: the features are named, with the reason for each.
2. **Update the map first** when the change adds, moves or removes something a user can reach. Completion: `map.mjs check` exits 0 on the changed app.
3. **Drive** every path in scope: `map.mjs start`, then `map.mjs drive "$RUN" <feature>...`. Look at what you changed as well, with `app start`, `app open` and `app screenshot` (it goes to `.verify/out`): the map proves what it lists, and your change may look wrong in a way it does not. Completion: `map.mjs report "$RUN" <feature>...` lists no path as `no result recorded`.
4. **Fix and drive again.** Editing the app, a built file it runs from, or a script in the skill turns earlier passes into NOT_RUN. Completion: `report` exits 0, or the paths that still fail are in your reply.
5. **Clean up, then report.** Completion: what you started is stopped, and the evidence is still at the path you report.

## What counts as proof

- The real path: what a user presses, types or sends, through `app`. No internal setters, test-only routes or database writes standing in for the action. Setting up preconditions that way is fine.
- Action and result: the state before, the action, the state after, and a second look at what was stored, sent or written.
- One path proves one path. A passing button says nothing about the keyboard shortcut. `map.mjs record` refuses shared evidence.
- What cannot be driven is NOT_RUN with what was tried and what is missing. A missing seed or login is written in that feature's `Gotchas`.
- A path that spends money, messages people or changes shared data runs on a sandbox. Without one it is NOT_RUN.

## Report

Lead with the counts line of `map.mjs report`, then each FAIL and NOT_RUN with its reason, then the evidence folder. Show the map with `map.mjs tree "$RUN"` or as a page through `arc-html-response`. Say which features were in scope, what is `INCOMPLETE`, which passes had errors in the page, which were driven headed, and what a stand-in (a mock, a container, a local stack) did that the real target was not seen to do.
