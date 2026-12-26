---
name: arc-system-architecture
description: Decides where each part of a system runs.
disable-model-invocation: true
---

# System architecture

An architecture here is a placement. It records every component, where it runs, how it is reached, what starts it, and where its state and secrets live. Start from what is observed, not from memory. Place each part as low as its needs allow, draw it, and write it as code only when asked to set it up.

In `arc-design`'s pyramid this skill is the architecture side of every level: what has to run behind a page, an app, a live connection or a 3D scene. [references/placement.md](references/placement.md) says which rung each level needs.

This skill owns the wiring between parts: platforms, tunnels, hosts, schedules, clusters, DNS, and the infrastructure code for them. The app inside a part belongs to its own layer: `arc-web-production` for a web app (its deploy guide covers its own Alchemy stack), `arc-salesforce-engineering` for an org.

**Not for:** building the app itself (`arc-web-production`), work inside a Salesforce org (`arc-salesforce-engineering`), or learning system design step by step (`arc-system-design`).

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Take the inventory.** Run `bash <skill-dir>/scripts/inventory.sh <repo>`, adding `--machine` when the system runs on this machine. It is read-only. Add what the user tells you, marked as told. Completion: every existing component has where it runs, marked `observed`, `told` or `unknown`.
2. **State the requirements.** For each component, existing or new, write down:
   - reach: me, my devices, a team, or the public;
   - trigger: requests, a schedule, or a queue;
   - lifetime: today, weeks, or must not expire;
   - state: none, per user or room, relational, or files, and who else reads or writes it;
   - runtime: JavaScript on Workers, or something else;
   - secrets, a custom domain, and a cost ceiling.

   Ask only for the answers that would change a placement, through the harness's question dialog. Completion: every requirement is written, and an unknown one says unknown.
3. **Place each component.** Read [references/placement.md](references/placement.md) now. It holds three choices per component: the runs-on ladder, the reached-by options, and the triggers. It also holds the rule for reaching state another component owns. Completion: each component has one sentence naming where it runs, how it is reached and what starts it, and the requirement behind each choice. Nothing sits higher on the ladder than a requirement asks for.
4. **Review it.** Read [references/review.md](references/review.md) and fill its table for each component: what happens when it is down, where its state lives and how it is backed up, where its secrets live, who can reach it, its cost, and how to undo it. Completion: every cell is filled, an unknown one says unknown, and every public surface is listed.
5. **Draw it** on a page by `arc-html-response`'s rules. Its diagram rules hand off to `arc-diagram`: write a Mermaid `flowchart` with subgraphs for trust boundaries and `%% @arc` roles for components; for a proposed change, draw both states in one flowchart with its `%% @arc compare` comment, which lines them up and marks each change, and list the changes in a ledger. Build and check the page with `node <arc-html-response>/scripts/figure.ts <page.html> --diagram <source.mmd>` (it renders, embeds, runs the checks and writes one combined screenshot; if `arc-html-response/node_modules` is missing, run `npm install` in `arc-html-response` once); don't read `components.html`, `lint.sh` or `check-layout.mjs`; get a single kit block with `component.ts <name>`. This is where the look applies, because `arc-html-response` takes it from `arc-design` and `arc-diagram`'s `arc` theme matches it. Completion:
   - every box is a component from step 1 or one placed in step 3, labelled with where it runs;
   - trust boundaries (internet, edge, tailnet, host, org) are drawn as groups;
   - every arrow is labelled with its protocol and port, or with its binding or trigger name (a Worker binding, a cron schedule);
   - the whole main request path, its nodes and every edge from entry to end, is the one accent path (`%% @arc focal-node` and `focal-edge`, up to four of each); side branches stay plain;
   - an unknown is drawn dashed and labelled unknown;
   - a tag names the kind or shape, never the node's own name again.
6. **Write it as code** only when the request is to set it up. Use the tool and the verify command that placement.md gives for each choice. Setup clicked together in a dashboard doesn't count as done. Completion: each verify command passes, and nothing has been applied yet.
7. **Apply only when asked.** Confirm first whenever a step opens a public URL, costs money, or destroys state, and state the undo before confirming. Completion: the reply gives each endpoint, a check run against it (`curl`, an API check), and the undo command.
8. **Report** through `arc-html-response`. The page from step 5 is the report. Put the decision first, then the diagram, then the step 4 review table. A plan or review ends there. When steps 6 or 7 ran, end with `arc-html-response`'s packet. Completion: the page shows the decision, the diagram and the table, and every check in a packet is labelled `PASS`, `FAIL` or `NOT_RUN`.

## Maintaining this skill

After changing `scripts/inventory.sh`, run `bash <skill-dir>/tests/test-inventory.sh`. It builds a fixture repo with one file of each kind and checks the report. It needs no network.
