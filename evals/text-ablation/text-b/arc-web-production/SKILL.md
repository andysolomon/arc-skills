---
name: arc-web-production
description: Builds web apps that last, on the Effect stack - Foldkit (The Elm Architecture on Effect v4, no React), Vite, tests that run without a browser, and an Alchemy stack that deploys to Cloudflare. Use when asked to build, extend, restyle, test or ship a real web app, dashboard or frontend; when a Lakebed prototype has outgrown Lakebed; or to render app data as a script-free page. Not for one-off answers and reports (arc-html-response), throwaway shared-state prototypes (Lakebed, through arc-html-response), screens inside a Salesforce org (arc-salesforce-engineering), or deciding where a system runs (arc-system-architecture).
---

# Web production

[template/](template) is the stack: a small working Foldkit app, its tests, a mock API, the Worker and the lints. Copy what it does. `npm run check` holds you to its rules, so this file has only what a check can't decide.

1. **Pick the lowest rung that serves.** Nobody types into it: a static page (`npm run static`, `arc-html-response`). A throwaway: a Lakebed capsule (`arc-html-response`'s `lakebed.md`). It must last, needs npm packages or its own domain: this app.
2. **Baseline first.** New app: `cp -R <skill-dir>/template/. <app>`, `git init`, `npm ci`, `npm run check`. Existing app: run its check. Stop if it fails before you change anything. A restyle touches only `src/tokens.css` and `src/styles.css`, and may start with a failing style lint.
3. **Design the states before the screen.**
   - Every write gets its own phase (Saving, Saved, Failed), kept in the Model by id, with its key. A retry sends the same key. A write on an existing item sets a value, never flips one.
   - Ignore a reply for an item that has left the phase it was sent from. After a write, the row waits for the next list load. A load settles every row it contains that isn't saving, so a lost reply doesn't leave a pointless Retry.
   - Keep the last good data on screen. Say what failed in words the user can act on.
4. **Change the Worker, the mock and `scripts/api-check.ts` together.**
5. **Look at it** at 320 px and desktop, light and dark, in every state. The switches are at the top of `scripts/mock-api.ts`. What you didn't look at is `NOT_RUN` in the reply.
6. **A deploy makes a public URL with no sign-in.** Ask first, then follow [references/deploy.md](references/deploy.md).

## Not obvious

- Effect is v4; most examples online are v3. Read `node_modules/effect/ai-docs` and `node_modules/foldkit/dist/**/*.d.ts`.
- Story refuses a Message while a Command is unresolved, and doesn't run `init`. Test two requests in flight by calling `update` twice.
- An `HttpClient` built outside `execute` turns the Command's type into `unknown`, and the error points at `update`.
- `cf:dev` runs workerd as a separate process: stop it with SIGINT to the process group, or the port stays held.
- Don't raise a version pin as a side effect.
