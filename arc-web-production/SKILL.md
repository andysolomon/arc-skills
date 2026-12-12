---
name: arc-web-production
description: Builds web apps that last, on the Effect stack - Foldkit (The Elm Architecture on Effect v4, no React), Vite, tests that run without a browser, and an Alchemy stack that deploys to Cloudflare. Use when asked to build, extend, restyle, test or ship a real web app, dashboard or frontend; when a Lakebed prototype has outgrown Lakebed; or to render app data as a script-free page. Not for one-off answers and reports (arc-html-response), throwaway shared-state prototypes (Lakebed, through arc-html-response), screens inside a Salesforce org (arc-salesforce-engineering), or deciding where a system runs (arc-system-architecture).
---

# Web production

[template/](template) is the stack and its documentation: a small working Foldkit app (The Elm Architecture on Effect v4, no React), its tests, a mock API, a Cloudflare Worker and the lints. Copy what it does. `npm run check` must pass; it holds the app to the template's rules and the Worker and the mock to one contract. API reference: the types in `node_modules/foldkit/dist/**/*.d.ts` and `node_modules/effect/ai-docs`.

1. **Pick the rung.** Nobody types into it: a static page (`npm run static`). A throwaway: a Lakebed capsule (`arc-html-response`'s `lakebed.md`). It must last, needs npm packages or its own domain: this app.
2. **Start from a pass.** New app: `cp -R <skill-dir>/template/. <app-dir>`, `git init`, `npm ci`, `npm run check`, then rename it. Existing app: run its check. If it fails before you change anything, stop and say so.

## Cases

- **A restyle** changes only `src/tokens.css` (a copy of `arc-design`'s) and `src/styles.css`. It may start with a failing style lint.
- **See a state on screen:** the switches are at the top of `scripts/mock-api.ts`.
- **Run the full stack, or deploy:** [references/deploy.md](references/deploy.md). A deploy makes a public URL with no sign-in, so ask first.
