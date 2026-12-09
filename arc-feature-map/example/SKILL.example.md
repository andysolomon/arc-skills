---
name: verify-notes
description: Drives the Notes web app in a real browser and over HTTP to prove a feature works, from a map of every feature. Use before saying a change to Notes is done, to check which features a change touches, to look at the running app, or to reproduce a bug in it.
---

# Verify Notes

Notes is a Foldkit web app in front of an HTTP API. [features/README.md](features/README.md) maps every feature, how a user reaches it and what proves it. `app` drives the real app. Run everything from the repository root, in a shell that starts with:

```bash
V=.agents/skills/verify-notes; export PATH="$PWD/$V/scripts:$PATH"
```

## Launch

Once per checkout:

```bash
npm ci
app setup          # the browser driver, in .verify/tools. Needs a Chromium: on PATH, or CHROME_PATH
```

`app start` starts `npm run mock` and `npm run dev` on free ports, waits until the page and the API behind it both work, and prints the URL. `app start FAIL_SAVES=1` passes one of the mock's switches. Notes are kept in memory, so every instance starts empty and any number can run side by side: `APP_SESSION=<name>` names one.

## Doctor

```bash
app doctor
```

Read-only. Exit 0 means the processes are the ones `app start` launched, they hold their ports, the page is Notes and the API answers through it. Run it first when something surprises you.

## Drive

By hand, to look at a change:

```bash
app start
app open
app snapshot
app aria-fill --accessible-name Note --text "Buy milk"
app aria-click --accessible-name Add
app expect --role listitem --has-text "Buy milk"
app screenshot proof.png
app errors                 # what went wrong in the page: uncaught and console errors, failed requests
app stop
```

To watch it, `app start --headed`. To look into something, `app explore` runs a `playwright-cli` command on the page that is open (`app setup --explore` once). What you see with it is not proof.

From the map, each path on an instance of its own:

```bash
RUN=$(node $V/scripts/map.mjs start)
node $V/scripts/map.mjs paths
node $V/scripts/map.mjs drive "$RUN" add-note/save@enter-key
node $V/scripts/map.mjs drive "$RUN" add-note view-notes    # whole features; no names means every path, about two minutes
node $V/scripts/map.mjs drive "$RUN" add-note --headed      # in a window, to watch it
```

Drive every path of each feature a change touches. Make a new `RUN` for each verification.

## Evidence

In `.verify/<run>/<feature>/<sub-feature>@<entry-point>/`: `transcript.txt` with each command, what it said and its exit code, and `before` and `after` screenshots and snapshots of the page. `errors.txt` is there when something went wrong in the page that the path did not check, and `trace.zip` when the path did not pass (`app trace open <file>`, then `app trace actions`). `.verify/` ignores itself in git.

```bash
node $V/scripts/map.mjs report "$RUN" add-note    # exits 0 only when every path in scope passed on the app as it is now
node $V/scripts/map.mjs tree "$RUN"
```

A pass from before an edit to the app, a script here or the path counts as NOT_RUN.

## Cleanup

```bash
app stop                               # the instance you started by hand
node $V/scripts/map.mjs stop "$RUN"    # what an interrupted drive left
```

Both stop only what they started. Evidence stays.

## Limits

The API behind these runs is `scripts/mock-api.ts`, in memory. The Cloudflare Worker keeps the same contract but is not driven here: run `npm run cf:dev` and `npm run api:check -- <url>` for it.
