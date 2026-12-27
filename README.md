# arc-skills

Agent skills (`arc-*`, [agentskills.io](https://agentskills.io) format) shared across machines and harnesses. Each folder is one skill. Its `SKILL.md` description says what it is for; `npx skills add andysolomon/arc-skills --list` prints them all.

## Install

```bash
npx skills add andysolomon/arc-skills -g --skill '*'     # every harness you use; or name one skill
npx skills update -g                                     # after new commits on main
./scripts/install.sh                                     # instead: link this checkout, so edits are live (--copy copies)
```

Use the CLI or the script, not both: `npx skills update` replaces the links with copies.

One skill installed alone does not bring the ones it uses: `arc-html-response` and `arc-web-production` check their look with `arc-design`; `arc-html-response` renders diagrams with `arc-diagram` and charts with `arc-chart`; `arc-interaction`, `arc-realtime` and `arc-3d` are overlays on `arc-web-production`'s template.

## Start a skill

Skills run only when you name them: `/arc-work-issue #14` in Claude Code, `$arc-work-issue #14` in Codex, `/skill:arc-work-issue #14` in Pi. Naming one also allows the skills its steps hand work to, which must be installed beside it. [INVOCATION.md](arc-creating-skill/INVOCATION.md) has the switches, and how to let a skill start by itself.

## Change a skill

```bash
bash scripts/ci.sh checks       # fast; what CI runs on every pull request
bash scripts/ci.sh templates    # the app templates and overlays; needs the network
bash scripts/evals-opencode-go/run.sh <skill-dir>    # the skill's evals/evals.json; needs a model
```

Text has to earn its place. Put a rule in a lint, type, template or test first, and write prose only for what those can't decide. `scripts/check-text.mjs` holds the total to a budget. [evals/text-ablation](evals/text-ablation/REPORT.md) has the evidence for that, and a harness to test a skill with and without its text.

A merge to `main` changes every machine: [sync-machines.yml](.github/workflows/sync-machines.yml) tells each one in [machines.txt](scripts/machines.txt) to fast-forward and relink. A new machine runs `scripts/install-sync-agent.sh` once; its header lists the token and secrets.

## How the delivery skills fit together

![Flowchart of the delivery skills: defining work routes to planning, then execute and ship](docs/delivery-skills-flow.svg)

Source: [docs/delivery-skills-flow.mmd](docs/delivery-skills-flow.mmd)

Not in the picture: the design levels start at `arc-design`, Salesforce integrations at `arc-sf-integration-architecture`, choosing checks at `arc-verification`, and choosing between two ways of working at `arc-eval`. `andrew-mode` sets how work is done, and applies only when called by name.

Models: plan and judge with the strongest (Fable, Sol); review a pull request with a strong model that didn't write it (Neon in Cursor, Sol, Opus, Fable); give bounded mechanical work to the cheapest that does it reliably.
