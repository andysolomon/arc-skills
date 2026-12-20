---
name: verify-jot
description: Drives the Jot terminal app through tmux, key by key, to prove a feature works, from a map of every feature. Use before saying a change to Jot is done, to check which features a change touches, to look at the running app, or to reproduce a bug in it.
---

# Verify Jot

Jot is a notes app in the terminal: `bin/jot`. [features/README.md](features/README.md) maps every feature, how a user reaches it and what proves it. `app` starts and stops Jot, and `tui` presses its keys and reads its screen. Run everything from the repository root, in a shell that starts with:

```bash
V=.agents/skills/verify-jot; export PATH="$PWD/$V/scripts:$PATH"
```

## Launch

Needs Node 20 or later and tmux 3.2 or later. Nothing to install or build.

`app start` runs `tui serve`, which starts a tmux server of its own, 80 columns by 24 rows, with Jot in it, and waits until Jot is on the screen. Each instance has its own home folder and notes file, so it starts with no notes, and any number can run side by side: `APP_SESSION=<name>` names one. Your own tmux sessions are never touched.

## Doctor

```bash
app doctor
```

Read-only. Exit 0 means the tmux server is the one `app start` launched and Jot is on its screen.

## Drive

By hand, to look at a change:

```bash
app start
tui key a
tui type "Buy milk"
tui key Enter
tui expect --line "> Buy milk"
tui screen jot.txt          # the screen as text, also written to .verify/out
app file notes.json         # what Jot stored
tui key q
tui expect --exited 0
app stop
```

To watch it, run `tui watch` in another terminal with the same `APP_SESSION`: it attaches to the instance's tmux server read-only, and `tmux detach` (Ctrl-B d) leaves. Watching is not proof, and a driven path refuses it.

From the map, each path on an instance of its own:

```bash
RUN=$(node $V/scripts/map.mjs start)
node $V/scripts/map.mjs paths
node $V/scripts/map.mjs drive "$RUN" add-note/save@a-key
node $V/scripts/map.mjs drive "$RUN"           # every path, about fifteen seconds
```

Drive every path of each feature a change touches. Make a new `RUN` for each verification.

## Evidence

In `.verify/<run>/<feature>/<sub-feature>@<entry-point>/transcript.txt`: each command, what it said and its exit code. Every `tui expect` prints the whole screen it saw, and whether Jot was running or had ended with which exit code. `.verify/` ignores itself in git.

```bash
node $V/scripts/map.mjs report "$RUN" add-note    # exits 0 only when every path in scope passed on the app as it is now
node $V/scripts/map.mjs tree "$RUN"
```

A pass from before an edit to the app, a script here or the path counts as NOT_RUN.

## Cleanup

```bash
app stop                               # the instance you started by hand, and its tmux server
node $V/scripts/map.mjs stop "$RUN"    # what an interrupted drive left
```

Both stop only what they started. Evidence stays.

## Limits

The screen is read as text, so colour, bold and the cursor are not seen. One terminal size is driven, 80 by 24. tmux is the terminal: a bug that only one terminal emulator shows is not seen.
