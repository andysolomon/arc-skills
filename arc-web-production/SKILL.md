---
name: arc-web-production
description: Builds and ships a Foldkit web app on Cloudflare.
disable-model-invocation: true
---

# Web production

[template/](template) is the stack and its documentation: a small working Foldkit app (The Elm Architecture on Effect v4, no React), its tests, a mock API, a Cloudflare Worker and the lints. Copy what it does. The work is done when `npm run check` passes; it holds the app to the template's rules and the Worker and the mock to one contract. API reference: the types in `node_modules/foldkit/dist/**/*.d.ts` and `node_modules/effect/ai-docs`.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

1. **Pick the rung.** Nobody types into it: a static page (`npm run static`). A throwaway: a Lakebed capsule (`arc-html-response`'s `lakebed.md`). It must last, needs npm packages or its own domain: this app.
2. **Start from a pass.** New app: `cp -R <skill-dir>/template/. <app-dir>`, `git init`, `npm ci`, `npm run check`, then rename it. Existing app: run its check. If it fails before you change anything, stop and say so.

## Cases

- **A restyle** changes only `src/tokens.css` (a copy of `arc-design`'s) and `src/styles.css`. It may start with a failing style lint.
- **See a state on screen:** the switches are at the top of `scripts/mock-api.ts`.
- **Run the full stack, or deploy:** [references/deploy.md](references/deploy.md). A deploy makes a public URL with no sign-in, so ask first.
