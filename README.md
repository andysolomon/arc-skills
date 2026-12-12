# arc-skills

Portable repository for ARC skills (`arc-*`) so they can be shared and installed on any machine.

## Contents

Each skill lives in its own directory and includes a `SKILL.md` entrypoint. Skills may also include an `evals/evals.json` suite consumable by [`arc-skill-eval`](https://github.com/andysolomon/arc-skill-eval). `bash scripts/evals-opencode-go/run.sh <skill-dir> [--runner <model>] [--judge <model>] [--case <id>]...` runs a suite on OpenCode Go models (default runner `glm-5.3`, judge `kimi-k3.1-pro`), with the key from `OPENCODE_API_KEY` or opencode's own login. It runs from a staged copy that starts each case with `/skill:<name>`, because Pi leaves manual-only skills out of the prompt.

## Starting a skill

Every skill here is manual-only: it runs when you name it, never because a request looks like a match.

| Harness | Start a skill | What keeps it manual |
|---|---|---|
| Claude Code | `/arc-work-issue #14`, also in the middle of a message | `disable-model-invocation: true` in `SKILL.md` |
| Codex | `$arc-work-issue #14` | `policy.allow_implicit_invocation: false` in `agents/openai.yaml` |
| Pi | `/skill:arc-work-issue #14` | `disable-model-invocation: true` in `SKILL.md` |

Starting a skill is also the go-ahead for the skills its steps hand work to, so `/arc-work-issue` still commits and ships through `arc-conventional-commits` and `arc-git-pr-check`. The agent reads the next skill's `SKILL.md` from the folder beside it. A skill installed without its siblings can't hand off.

`node scripts/check-skill-rules.mjs` runs in CI and fails on a skill that could start by itself, has a trigger-style description, hands off without the handoff line, has no completion criteria or evals, or reaches 200 lines. To let one skill start by itself, follow "Model-invoked" in [`arc-creating-skill/INVOCATION.md`](arc-creating-skill/INVOCATION.md).

## Skill pipeline

How the planning, creation, and execution skills fit together. `arc-defining-work` is the entry-point router when the destination tracker is open; go straight to a specialist when it is already fixed. The canonical story contract (job story + verifiable checklist acceptance criteria + `W-` numbering) lives in [`arc-creating-user-stories/STORY_FORMAT.md`](arc-creating-user-stories/STORY_FORMAT.md).

```mermaid
flowchart TD
    subgraph define [1 — Define work]
        DW[arc-defining-work<br/>destination router]
        CUS[arc-creating-user-stories<br/>GitHub Issues backlog]
        PRD[arc-prd-to-issues<br/>PRD → tracer-bullet slices]
        LIN[arc-linear-issue-creator<br/>Linear bulk creation]
        AA[Agile Accelerator path<br/>inline in arc-defining-work]
        BF[arc-bug-finder<br/>defect intake]
    end

    subgraph plan [2 — Plan]
        PW[arc-planning-work<br/>plan an existing item]
        IPP[arc-implementation-plan-progress<br/>docs/ plan + progress artifacts]
        PS[arc-plan-schedule<br/>spec, linked stories, waves + schedule page]
    end

    subgraph execute [3 — Execute & ship]
        WI[arc-work-issue<br/>one issue, worktree → PR per --ship]
        PI[arc-parallel-implement<br/>batch of planned stories]
        BX[arc-bug-fixer<br/>work a filed bug]
        PRL[arc-pr-review-loop<br/>review → comment → iterate]
        CC[arc-conventional-commits]
        PRC[arc-git-pr-check<br/>--ship merge / auto / pr]
    end

    DW -->|GitHub + codebase/ideas| CUS
    DW -->|GitHub + PRD| PRD
    DW -->|Linear| LIN
    DW -->|Agile Accelerator| AA
    BF -->|files ticket| BX

    CUS --> PW
    PRD --> PW
    LIN --> PW
    AA --> PW
    PW -.->|shares the plan/progress artifact contract| IPP
    PRD -->|filed stories| PS
    PS -->|wave 1| PI

    PW --> WI
    PW --> PI
    WI --> CC --> PRC
    PI --> CC
    BX --> CC
    PRC -->|--ship pr| PRL
    PRL -->|approved| PRC
```

### Arc Pi native parallel compatibility

`arc-parallel-implement` runs on Arc Pi's native subagents: it uses the
`subagent_spawn` plus `subagent_wait` surface only when both tools are exposed.
If either is missing, stop and report the blocker instead of simulating fan-out.
The native surface is nonblocking, session-scoped, and limited to four active
children. Batch larger sets, record each `arc-sub-...` ID, wait and inspect each
wave, and use `subagent_check`, `subagent_list`, `subagent_cancel`, or the
`/subagents`/`/sub` dashboard for lifecycle control. Native children use a
relative existing cwd inside the current project, so parallel worktrees belong
under `.arc/worktrees/` and that path belongs in clone-local `.git/info/exclude`.

Native children are isolated coding sessions without nested delegation,
extensions, or GitHub/shipping authority. The parent still owns planning,
acceptance, review, commit, PR, merge, and deploy decisions. Runner aliases are
never passed as a `subagent_spawn` model value.

Model tiers are routing guidance, not runner route names. **Premier parent/planning:** Fable and Sol. **Independent PR review:** latest Neon (Cursor harness only), Sol, Opus or Fable only, subject to runtime availability and independence from the implementation model. **Other reasoning tasks:** GPT 5.5, Opus, Terra, Grok 4.5, GLM 5.2, and Luna. **Dumb/mechanical:** Composer 2.5, Sonnet 5, Haiku 4.5, Qwen 3 235B, MiniMax M3, Kimi 2.6, 5.4 nano/mini, and Deepseek variants. Prefer the cheapest tier that reliably fits the bounded phase while keeping planning, acceptance, review judgment, and approval with the parent.

`arc-work-issue` handles issue delivery. When independent review is requested before merge, it opens the PR for `arc-pr-review-loop`, then ships through `arc-git-pr-check` after checks and required approvals clear.

Support skills: `arc-gitlab-glab` (GitLab delivery), `arc-creating-skill` + `arc-creating-evals` (author/maintain skills), `arc-system-design`, `arc-contract-review`, `arc-ideabrowser-openclaw-flow`, `arc-project-deploy-portfolio-sync`, `arc-sf-jwt-bearer`.

Schedule skill: `arc-plan-schedule` turns a plan into a GitHub spec issue and tracer-bullet stories joined by native "blocked by" links, or puts stories already filed under a spec or PRD on a schedule. It installs a generator (`assets/schedule/build.mts`, run by Node 24 or Bun) and a workflow that rebuild one Postplan page after every merged pull request: what is built, the waves of stories that can run side by side (computed from the blockers, never assigned), a Gantt where each bar starts when its blockers finish, and a table. Wave 1 is the input to `arc-parallel-implement`. It runs in arc-chalk (`scripts/redesign-schedule/`) and miniplan (`scripts/status-page/`).

Verification chooser: `arc-verification` picks the mix of checks a change or a repo needs before its code can be trusted, from the 42 techniques of Cindy Sridharan's chart (before production, deploy, release, post release). It names the risks, matches each to the earliest check that can see it, has each check seen to fail, and says what stays unproven. `assets/inventory.mjs` lists, read-only, which techniques a repo has and whether CI runs them, with the file that shows it. It hands user-visible paths to `arc-feature-map` and event orders or all-sizes rules to `arc-formal-verification`. `tests/test-inventory.sh` proves the inventory.

Verification skill: `arc-feature-map` gives an app runtime verification in two halves, so an agent can check its own work. The feature map is the app's sitemap: what features exist, how users reach each one, what proves it works. The `app` CLI drives the real app (`app aria-click --accessible-name "Settings"`, `app snapshot`, `app screenshot proof.png`, `app expect`, `app errors`, and `http` and `exec` for APIs and command-line apps). The map is written in `app` commands, so `map.mjs drive` runs it as it stands, in a headless Chromium through Playwright, or in a window with `--headed`. A path that fails keeps its trace, and `app explore` runs `playwright-cli` on the open page to find out why, which never counts as proof. Both are copied from `assets/` into the app's own `verify-<app>` skill, with `app.config.mjs` for what is particular to the app. `map.mjs check` fails on a surface of the app that is neither mapped nor left out with a reason; a PASS needs its own evidence, and a pass from before an edit counts as NOT_RUN. `example/` is a finished map of the `arc-web-production` template. `tests/test-map.sh` proves the tools, and `tests/test-example.sh` drives the example in a real browser. The map's files use the same four sections as pstack's `create-verification-skill`.

Formal verification skill: `arc-formal-verification` is the other half of `arc-feature-map`: rules checked over every case, not one run. A claim is one promise in plain words with the spec that checks it. TLA+ models a state machine and checks every order of events; Lean proves a statement for every input; a verifier that reads the code (Kani, CBMC, Dafny) or generated inputs run as a `command` claim. Each model has a bridge that runs the real code beside it, so a proof about a model can't pass as one about the code. Each property and each bridge must be seen to fail on a break, and a claim is stale as soon as the code it covers changes. `assets/formal.mjs` (copied into the repo's `formal-<app>` skill) fetches pinned tools and runs it all: `setup`, `check`, `run`, `break`, `verify`, `sync`, `show`, `chart`. `chart` draws a TLA+ claim's checked states as a Mermaid statechart in the reader's words, of any size, with the states that break a promise in red and the path to each; a Lean claim as what each theorem rests on. A chart's words can't hide a break. `example/` has one TLA+ and one Lean claim about the `arc-web-production` template. `tests/test-formal.sh` proves the tool's own rules with no downloads, and `tests/test-example.sh` runs the example with TLC and Lean. Its principles follow pstack's `create-formal-verification-skill` and `statechart`.

Design pyramid: an upside-down pyramid of five levels under `arc-design`, narrow at a static page and wider as each level adds something to run. Each level has a UI side and an architecture side. Level 1 is a page (`arc-html-response`), on one of two rungs: static, or scripted with one inline script for clicks CSS can't handle. Level 2 is an app (`arc-web-production`). The three levels above start from the app template and add an overlay to it, each with a test that proves the overlay on the current template in a real browser: `arc-interaction` (level 3) for a swipe that carries its velocity, rows that travel when a list changes and a spring the user can catch, through Motion's `animate()` in a Foldkit Mount; `arc-realtime` (level 4) for a room WebSocket on the app's Durable Object, presence, reconnect with catch-up and a WebRTC data channel; `arc-3d` (level 5) for a three.js scene coloured from the tokens, with `arc-webgl-performance` for frame rate. `arc-system-architecture` is the architecture side of every level. A tool that outputs a file is a maker, not a level: `arc-design/makers.md` lists them, `arc-design/film.md` holds the rules for a HyperFrames film, and `arc-design/reviews.md` lists the review skills that check finished work. `arc-web-production` builds web apps on the Effect stack: Foldkit (The Elm Architecture on Effect v4, no React), Vite, Story and Scene tests that run without a browser, and an Alchemy stack that deploys to Cloudflare. It starts from `template/`, a small working app with a mock API, a script-free static render and a Worker with a Durable Object; `tests/test-template.sh` proves a clean copy installs, typechecks, tests and builds. `arc-design` sits on top: it picks the level and the skill for a request and holds the one look every layer shares (`tokens.css`, checked against each copy by `scripts/check-tokens.mjs`), plus the taste and motion rules. Type is Geist first with system fonts behind it (the app template bundles the font files), and motion is CSS first, with Motion's `animate()` allowed from level 3 for three named cases. `arc-salesforce-engineering` builds screens and configuration inside a Salesforce org as a Salesforce DX project: Lightning Web Components with Jest tests, Apex that runs as the user, permission sets and Flows, deployed with the `sf` CLI (validate, then quick-deploy for production). It starts from `template/`, an account list with every state, its Apex and a permission set. `scripts/sync-tokens.mjs` generates the org's token module from `arc-design` (Salesforce blue, light values). `tests/test-template.sh` proves a clean copy passes without an org. `arc-system-architecture` decides where each part of a system runs, from a local process to Tailscale, Lakebed, Cloudflare, a container or Kubernetes, always the lowest rung that meets its needs. It reviews failure, state, secrets, reach, cost and undo, and draws the result as an architecture page. `scripts/inventory.sh` takes a read-only inventory of a repo and machine first; `tests/test-inventory.sh` checks it against a fixture.

Design skill: [`arc-article-to-images`](arc-article-to-images/SKILL.md) turns articles into source-grounded editorial images and educational carousels. Its default field-notes style uses warm paper, bold headlines, italic subtitles, cobalt accents, and explanatory diagrams. It delivers PNGs with source notes and alt text, using available image-generation or deterministic rendering tools. Example: `Use arc-article-to-images to turn <article URL> into a five-card field-notes carousel.`

For arc-reader, its cover mode follows the article structure: one article cover and one for every subsection, including nested subsections. Example: `Use arc-article-to-images to create article and subsection covers for <article URL>.` The number of covers follows the source; the app integration is described in the skill's [cover reference](arc-article-to-images/references/article-covers.md).

Response skill: `arc-html-response` answers structured replies (explanations, comparisons, plans, reviews, work reports) as a small HTML page instead of terminal prose. Every page follows this skill's static page contract (no JavaScript, inline CSS, no local paths; the rules Postplan 0.0.4 required, still enforced by `scripts/lint.sh`, while publishing uses postplan@0.0.6), leads with figures (charts, diagrams, motion and CSS-only interaction such as step-through diagrams, before/after switches and hover read-outs, all from `components.html`), and is checked by `scripts/lint.sh` (tests in `tests/test-lint.sh`). The scripted rung allows one inline script that keeps and sends nothing, for a strict Back-and-Next walk or a sortable table (`scripted.html`, checked by `lint.sh --scripted`); it reads in full on Postplan with the script off and links a claude.ai Artifact that runs it. Every figure is chosen from `figure-catalog.md`, which lists all 52 visual types of [diagram-design](https://github.com/cathrynlavery/diagram-design) beside the kit's own figures, and each page records a figure plan (three or more types considered per claim, from two or more groups) that the lint checks; `tests/test-catalog.sh` keeps the catalog in step with the installed diagram-design. Types the kit has no maker for go through the optional diagram-design skill with the `arc-postplan` profile (`diagram-profile.md`, adapted from that project's MIT-licensed style guide; `scripts/install.sh` copies it to `~/.diagram-design/profiles/`). Charts come from `scripts/chart.mjs`. An illustration (opt-in) is a Hairline figure from [lucasmarkes/hairline](https://github.com/lucasmarkes/hairline), captured as a themed still by `scripts/hairline.mjs` with the live figure linked, or else a card from one of four MengTo/Skills styles (`illustration-isometric-mono`, `illustration-teal-spot`, `illustration-line-interior`, `illustration-halftone-line`). Requests that need state (a vote, a shared checklist, live numbers) route to a [Lakebed](https://lakebed.dev) app first, Cloudflare when they outgrow it; `lakebed.md` is the build, test and hand-over guide. Changes to the skill pass a release gate: three fresh-agent runs and a worst-case preview (`tests/fresh-agent.md`). It renders the page inline in T3 Code, publishes keepable write-ups to Postplan, and ends work reports with a review packet (revision, changes, evidence, PASS / FAIL / NOT_RUN checks, open items). Pages take a theme (`themes.md`): the default is `arc-design`'s look, `paper` puts `arc-plan-design`'s look on any page in light and dark (`scripts/apply-theme.mjs` applies it, `scripts/check-theme.mjs` checks its tokens, `tests/test-themes.sh` keeps it equal to the plan look), and `explainer` is the card look. It sits beside the pipeline rather than in it: any skill's final report can go through it.

Plan design skill: `arc-plan-design` turns a plan (a plan file and its progress checklist, a PRD, a Postplan page) into an HTML page and publishes it to Miniplan or Postplan. It has three layouts built from the same facts: a sheet (the whole plan: phases, the current tasks, decisions, risks, scope, commands), a board (a one-screen status view whose phase lane folds to six boxes), and slides (a deck of full-screen slides that animate as they scroll in, with no script). Every phase and task takes one of four states, done, now, next or later, with one `now`. Pages use the `arc` theme by default: `arc-design`'s tokens, with pink for now and green for done, in dark or light by the reader's setting. The `paper` theme is there when the user asks for it: cream paper, square ink boxes, one red mark and Inter Tight headlines, measured from a reference film. `scripts/apply-theme.mjs` moves a page between the two, and the skill's own `scripts/lint.mjs` checks either one (tests in `tests/test-lint.sh`).

### Salesforce integration skills

The `arc-sf-integration-*` skills decide how to build a Salesforce integration and leave the building to other skills. Each decision skill asks the questions that change the answer. It picks one option for each data flow or authentication leg from a decision table and checks that option against a limits table. It ends with a decision record and a build list. The build list names the skill to run next for each component: a skill from the `integration` plugin in Salesforce's [sf-skills](https://github.com/forcedotcom/sf-skills), `arc-salesforce-engineering`, `arc-sf-jwt-bearer`, or the `alchemy-salesforce` provider for credentials and client apps.

`arc-sf-integration-architecture` is the entry skill. It runs the seven decision skills in the order below, goes back to an earlier skill when a later one changes its answer, and joins the records into one design document with one build list. Run a decision skill directly when only that decision is needed.

1. `arc-sf-integration-requirements` lists the systems and flows, writes functional and measurable non-functional requirements, and records constraints, regulation, and data residency. It also audits an existing landscape for the component that causes a symptom.
2. `arc-sf-integration-pattern` picks the integration pattern and the Salesforce mechanism, which is an outbound option or an inbound API. It lists what the other system must support, checks the limits, and lists the components to build.
3. `arc-sf-integration-auth` picks the OAuth flow and the External Client App for calls into Salesforce. It picks the Named Credential and External Credential for callouts, the roles in single sign-on, and any certificates or mutual TLS.
4. `arc-sf-integration-security` hardens the integration after auth: the integration user, network and session limits, transport, secret storage, encryption, and data classification.
5. `arc-sf-integration-scale` sizes each flow for volume, latency, and concurrency, and plans large loads, purges, and extracts.
6. `arc-sf-integration-error-handling` decides who handles each failure, the retries, idempotency, replay, escalation, and recovery after downtime.
7. `arc-sf-integration-monitoring` picks the Event Monitoring event types, how the data arrives, and the alerts and reports to build.

`arc-sf-docs-fetch` downloads current Salesforce documentation into a local cache for checking these facts. developer.salesforce.com and help.salesforce.com return HTTP 403 to curl and web-fetch tools, so the skill drives the T3 Code preview browser. It reads the `llms.txt` indexes, fetches developer pages as Markdown one at a time, reads rendered help and atlas pages through a same-origin iframe, and saves the results as browser downloads that `scripts/unpack.py` turns into files. The limits tables were checked against pages fetched this way on 2026-12-01.

Each skill installs alone, so each skill keeps the limits it uses in its own `references/limits.md`. `node scripts/check-sf-limits.mjs` fails when one limit id has two different values. Every row in a limits table links the Salesforce documentation page it comes from.

### Mode skills

`andrew-mode` sets how work is done: reply shape, autonomy limits, what counts as verified, context hygiene, and prose discipline. It governs behavior only. Every workflow step defers to the arc skill that owns it, so the mode skill never routes work and never ships it.

Invoke it alongside a pipeline skill rather than instead of one.

## Install (recommended: skills CLI)

These are open agent skills ([agentskills.io](https://agentskills.io) `SKILL.md` format), so any harness that reads skills can use them. The `vercel-labs/skills` CLI installs them into the universal folder `~/.agents/skills` (read by Codex, Pi, Cline, Warp, Zed and others) and links them into harnesses with their own folders (Claude Code, Cursor, OpenCode, Copilot and others).

### Install all ARC skills globally, for every harness you use

```bash
npx skills add andysolomon/arc-skills -g --skill '*'
npx skills update -g      # after new commits land on main
```

Without `-a`, the CLI asks which harnesses to link (and remembers the answer).

### List available skills in this repo

```bash
npx skills add andysolomon/arc-skills --list
```

### Install all ARC skills in the current project (cwd)

```bash
npx skills add andysolomon/arc-skills --skill '*'
```

### Install all ARC skills in cwd for Claude Code + Codex only

```bash
npx skills add andysolomon/arc-skills -a claude-code -a codex --skill '*'
```

### Install all ARC skills globally for Claude Code + Codex

```bash
npx skills add andysolomon/arc-skills -g -a claude-code -a codex --skill '*'
```

### Install only specific skills

```bash
npx skills add andysolomon/arc-skills -g -a claude-code -a codex --skill arc-implementation-plan-progress --skill arc-ideabrowser-openclaw-flow
```

### Copy mode (instead of symlinks)

```bash
npx skills add andysolomon/arc-skills -g -a claude-code -a codex --skill '*' --copy
```

## Local installer (for working on the skills)

```bash
./scripts/install.sh
```

This installs the same layout as the CLI, but links each skill to this checkout so edits are live:
- `~/.agents/skills/<name>` links to the checkout (the universal folder)
- `~/.claude/skills/<name>` links to `~/.agents/skills/<name>`

It also removes the `~/.codex/skills` links that older versions made, since Codex reads `~/.agents/skills`. Use the CLI or this script, not both: `npx skills update` replaces the links with copies.

`./scripts/install.sh` also links each skill into `~/.cursor/skills`.

## Keep every machine on main

A merge to `main` runs [`.github/workflows/sync-machines.yml`](.github/workflows/sync-machines.yml). The job joins the tailnet and asks each machine to fast-forward a published clone and relink its global skills. Pull requests do not run it. The repo is public, and a fork must not be able to start a sync.

The machines are omarchy, Quattro, the Mac mini, and the MacBook. Tailscale names are in [`scripts/machines.txt`](scripts/machines.txt). The MacBook is the SSH host `macbook`, which is `qianas-macbook-pro` on the tailnet.

Each machine runs `scripts/install-sync-agent.sh` once. That starts a listener on `127.0.0.1:8766`, publishes it on the tailnet at `https://<machine>.tail1b9428.ts.net:8488` (tailnet only, not a public funnel), and starts a timer. The timer runs the same sync every six hours, and once after boot, so a machine that was asleep for the merge still catches up. The published clone is `~/.agents/src/arc-skills`. It is a mirror of `main`. Edit skills in a normal checkout; the next sync points the global links back at that mirror.

The listener checks a bearer token in `~/.config/arc-skills/sync-token`. The workflow sends the same value from the `ARC_SKILLS_SYNC_TOKEN` secret. The first install writes a token when that file is empty. Copy that file to the other machines, or pass `ARC_SKILLS_SYNC_TOKEN` into their install. A machine that does not answer is reported as unreachable and does not fail the workflow. A machine that answers and then fails the sync does.

The workflow also needs `TAILSCALE_AUTHKEY`: a reusable, ephemeral, preauthorized auth key with no tags, so the runner joins as you and the default tailnet policy applies. A tagged key needs an ACL grant from that tag to these machines. Create it in the Tailscale admin console under Settings → Keys.

```bash
bash scripts/install-sync-agent.sh
# then, on each other machine, with the same token:
ARC_SKILLS_SYNC_TOKEN="$(cat ~/.config/arc-skills/sync-token)" bash scripts/install-sync-agent.sh
```

## Dependencies between skills

Installing one skill with `npx skills add --skill <name>` does not install the others. These are the links that are easy to miss:

- `arc-html-response` checks a page's tokens with `arc-design`'s `scripts/check-tokens.mjs` (its step 5), or with its own `scripts/check-theme.mjs` on a page with another theme. `scripts/lint.sh` does not call that checker.
- `arc-3d` is applied to an app from `arc-web-production`'s template. `scripts/apply-overlay.sh` does not need that template checked out beside the skill: it compares `src/entry.ts` with `overlay-base.sha256`. The overlay test and `scripts/record-base.sh` do use the template in this repo.
- `arc-design/film.md` copies Geist from `arc-web-production/template/src/fonts/`.
- Level 3 and level 5 on one app: apply `arc-interaction`, then `arc-3d`. Each adds its test and lint to the scripts already there. `arc-design` step 1.2 says the order and the two `src/entry.ts` lines.
- The diagram-design profile `arc-postplan` is copied to `~/.diagram-design/profiles/` by `scripts/install.sh` only. `npx skills add --skill <name>` does not install it.

Run `bash scripts/ci.sh` before a pull request: it runs what `.github/workflows/ci.yml` runs (`checks` for the fast part, `templates` for the template and overlay tests). Changing a `SKILL.md`? Run `bash scripts/check-skills.sh`: the CLI silently skips a skill whose frontmatter isn't valid YAML (an unquoted `: ` in the description is enough), and this check fails when that happens.

Use `--copy` to copy instead of symlink:

```bash
./scripts/install.sh --copy
```
