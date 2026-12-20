# Inventory and the app CLI

`app help` lists every command. Reuse what the repo already has (its seed script, its mock API and its switches, its test accounts) from `app.config.mjs`.

## app.config.mjs

Its default export. [../example/scripts/app.config.mjs](../example/scripts/app.config.mjs) is a whole one. `ctx` is `{ root, dir, home, port, switches, url }` for this instance.

| Key | What |
|---|---|
| `ports` | names; each gets a free port in `ctx.port` |
| `url(ctx)` | the app's address, for `app open` and `app http` |
| `processes(ctx)` | `[{ name, command, port, env, cwd, ready }]`, started in order. `ready` is a URL that answers when it is up. `ctx.switches` are the `NAME=value` words of `app start` |
| `ready` | `{ role, name }` of something on every usable page |
| `doctor(ctx)` | an array of what is wrong. `app` itself checks that the processes are running and hold their ports. Read `ctx.switches`: an instance started with the API failing on purpose is not sick for it |
| `cdp(ctx)` | for an app that is itself a Chromium (Electron): its debugging address, so `app` attaches to it. Its windows are pages 1, 2 and on, with no `app open` |
| `path`, `env(ctx)` | for `app exec`: folders to put on `PATH`, and extra environment |
| `network` | `true` lets the page reach outside hosts. Otherwise only 127.0.0.1 and localhost resolve, so a font or an analytics script is not fetched |
| `chromeArgs` | extra browser flags |

Data folders and databases go under `ctx.dir`, which is made for the instance and removed by `app stop`.

## By surface

| Surface | Inventory reads | Drive with | Observe with |
|---|---|---|---|
| Web | router config or route files, plus controls: grep the views for roles and labels, or crawl the running app and print each role and name | `app open`, `aria-click`, `aria-fill`, `aria-press`, `aria-select` | `app expect`, `snapshot`, `screenshot`, then the stored data through `app http` |
| Canvas, WebGL | the controls around it, and the pointer and key handlers on it | `aria-drag`, `aria-wheel`, `aria-hover`, `aria-press`; `--css canvas` when it has no name | what the page says about the scene in text or attributes, else a judged screenshot |
| HTTP API | route table or OpenAPI file | `app http` | its checks, then a second `app http GET` of what changed |
| CLI | `--help`, recursively, for every subcommand and flag | `app exec -- <command>`: an empty folder with its own `HOME` | `app last`, `app file` |
| TUI | key bindings table and menus in source | a `tui` executable: a private tmux server (`tmux -L <session>`) with a fixed size, and `key`, `type`, `expect` commands. [../example/tui/scripts/tui](../example/tui/scripts/tui) is one | whole lines of the pane, and the exit code once it ends |
| Desktop (Electron, Tauri) | menus, windows, shortcuts, deep links | the web commands, attached through `cdp` in the config, with its own profile folder | as for web, and files written |
| Mobile | screens, deep links, share targets | a `device` executable over the simulator tools the harness allows | accessibility tree and screenshot |
| Library | the public exports | a consumer script that imports the built package | printed results, thrown errors, exit code |
| Salesforce org | apps, tabs, pages, quick actions, flows and permission sets in the project's metadata | a scratch org or sandbox: the browser as a user who has only the feature's permission set | the screen, and a SOQL read as that user |
| Jobs and messages | cron entries, queue consumers, mail templates | the trigger a person or the clock uses, with the clock or queue under your control | the effect: the row, the file, the message in a local catcher |

An inventory that greps source misses what is built at run time, and a crawl misses what is behind a state or a role. Use the one that misses less, and say in a comment what it misses. It must exit non-zero when it cannot read its source: an `|| true` is only for a kind of surface the app may have none of.

## Command-line apps

There is no server, so launch is: install and build once, and `app.config.mjs` has `path` and `doctor` and no `processes`. `app exec` runs a command in an empty folder with its own `HOME` and none of your environment, so it cannot read a login or your settings.

- An **entry point** is a way to start the work: a command, the same command fed by a pipe or a file, a key in a prompt.
- A **flag** that changes what the user gets is a sub-feature. Its inventory line goes in the `Surface:` list of the entry point it is used with. Flags that only tune (`--timeout`) share one sub-feature when one path can show each having its effect.
- Check stdout and stderr apart, the exit code of every refusal, and output to a terminal and to a pipe when they differ.
- To show that a command makes no network call, run it with none (`app exec -- unshare -rn <command>` on Linux).

## Launch

- Starts from empty data, migrates and seeds. Free ports and a data folder per run. Never attach to an instance the run did not start.
- Ready means usable: the page renders and the API answers through the page's own origin. A health check alone is not ready.
- Several runs side by side is the goal. When the app cannot do that, the skill says so and refuses to start a second one.
- A path that needs a failure (API down, slow, refused) gets it from a switch the app already has, or from stopping a process. Mock only where production already has a boundary. A stand-in for a store may have a read-only address the checks use (`app http GET --port store /rows`): "no test-only routes" is about the user's actions.
- Tools the skill needs but the app does not go in `.verify/tools`, never in the app's dependencies.

## Doctor

Read-only, exit 0 or a named problem: the processes are the ones this run started, the ports are theirs, the app is this app and this checkout, and the login works. When what runs is built (`dist`, a binary, an image), doctor also proves it was built from this source, by rebuilding to a scratch folder and comparing, or by a build stamp. List ignored built files in `scripts/artifacts`, one path per line, so a change to them undoes earlier passes. `app start` ends with it.

## Driving

- Controls by role and accessible name, never by position. A control `app` cannot name is also one a screen reader cannot: report it.
- Real input. `aria-fill` types each key and `aria-click` waits until the control can be clicked. Don't reach past the page.
- Wait for a state, never for a time. `expect` already waits. Expect something to appear before you expect it to go: a check for absence passes at once on something that has not appeared yet.
- To show that nothing happens, use `--stays <ms>`, and check the store too.
- `--text` is one element's whole text. `--shows` is for a sentence split over several.
- A value that changes every run (an id, a date) is checked around: `--includes`, `--has-text`, `--length`.
- `app open --new` is another person in another browser context. Later commands reach them with `--page 2`.

## Headless, headed, and looking into things

The browser is Chromium, driven through Playwright (`playwright-core`, pinned). Chromium only: a bug that only Safari or Firefox has is not seen, and the report says so for an app that promises them.

- **Headless** is the default and what CI runs.
- **Headed** is for a person to watch: `app start --headed`, or `map.mjs drive "$RUN" <path> --headed`. Actions wait half a second (`--slow <ms>` to change it). A pass in a window is marked `headed` in the report. A tiling desktop sizes the window itself, so the layout may differ (the transcript has the size), and a person can touch it: drive headless for the result you report. On Wayland it runs through X, because a window that cannot be seen is not drawn there.
- **`app errors`** is the page's own account. A process that only looks watches every page from before it opens, so an error between two commands counts. It exits 3 when part of the time was not watched.
- **`app explore <command>`** runs a `playwright-cli` command on the open page, for what `app` has no command for: `requests`, `request <n>`, `console`, `network-state-set offline`, `set-color-scheme dark`, `video-start`. `app setup --explore` once. It finds out why, and it is never proof: `map.mjs check` refuses it in a path, and what it did to the instance stays until `app stop`. When a path needs one of these, write a driver of your own.
- **Traces.** A path that does not pass keeps `trace.zip`: the commands, the film strip and the console, with no network (that takes code injected into the page). `app trace open <file>`, then `app trace actions` and `app trace console`. `APP_TRACE=0` turns it off.
- `app` dismisses a dialog, so `confirm()` answers no. A path that needs yes is driven by a driver of your own.

Never replace a check with `playwright-cli`: its `find` exits 0 when there is nothing to find, and its `fill` sets a field in one go where `app aria-fill` types each key.

## A driver of your own

For a surface `app` has no commands for, add an executable to `scripts/` with the same shape: small verbs, `APP_SESSION` for whose instance, `APP_OUT` for where files go, exit 0, 1, 2 and 3 as in `app help`, and a `stop` that `app stop` triggers (a process in `app.config.mjs`). To act on the page `app` has open, read `app status`: `folder` holds `profile/DevToolsActivePort`, whose first line is the browser's debugging port, and `pages` are its target ids in order. Name checks so that they only look: `map.mjs check` can only tell for `app`.

[../example/tui/scripts/tui](../example/tui/scripts/tui) is a whole one. `app start` runs its `serve` as the only process, which ends the tmux server on `app stop`'s signal. Its checks wait as `app expect` does. A key name tmux does not know is refused, because `send-keys` would type it as text.

## Cleanup

`map.mjs drive` stops each instance itself, and `map.mjs stop "$RUN"` stops what an interrupted drive left. `app stop` ends the process groups it started, after checking that the process start times still match, and waits for their ports. Never kill by name. Evidence is in another folder and stays.

## Evidence

`map.mjs start` makes `.verify/<run>/` at the repo root, and `.verify/` ignores itself in git. Each path's folder holds `transcript.txt` (every command, what it said and its exit code) and, for a page, `before` and `after` screenshots and snapshots. `record` refuses evidence that is outside the run, empty, older than the run, already used for another path, or a copy of another path's. `report` drops a pass whose evidence was lost or changed, or whose app, build, scripts or path text changed since. Traces and `errors.txt` hold what the page logged and the addresses it asked for. It cannot tell whether evidence shows what the proof says: that is the checks' job, and Build step 8 tests it. No secrets in evidence: use a test account, and keep tokens out of transcripts.
