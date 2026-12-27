---
name: arc-diagram-content
description: Turns a system or flow into diagrams and a narrated video.
disable-model-invocation: true
---

# Diagram content

Draw how something works as a few charts, then film a walk through them: the camera goes to each part as the narrator names it. Screenshots of the real thing sit beside the chart when there are any. The deliverables are the charts and one 1920×1080 MP4.

**Not for:** a diagram alone (`arc-diagram`), still explainer images (`arc-article-to-images`), or a screen recording.

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

`<skill-dir>` is this skill's folder. Its scripts are TypeScript on Effect, and need Node 24.2 or newer. When the skill's `node_modules` folder is missing, or has no `effect` in it, run `npm install` in `<skill-dir>` once. Run a step with `node <skill-dir>/scripts/film.ts <step>... <film-dir>`, or `film.ts on <host> <step>... <film-dir>` to run any step but `charts` on another machine over ssh (it installs the packages there the first time). Give each film its own folder, outside version control unless the user wants it kept.

## Steps

1. **Learn the subject from its source.** Read the code, run the app or read the document, and write down each state, part or message you will show with where you saw it. Completion: nothing planned for a chart rests on a guess.
2. **Draw the charts.** Write them as `charts/*.mmd` by `../arc-diagram/SKILL.md`: one idea a chart, about 5 to 11 nodes, wide rather than tall, a short sublabel under each name. Split a bigger system. A sequence is always tall: keep it to about 8 messages, and give each actor a role, tag and sublabel with `%% @arc actor`, or all are tagged SVC. Any type `arc-diagram` styles itself can be filmed; one it falls back to Mermaid for can't. Completion: each chart answers one question its title could ask.
3. **Collect the pictures.** Capture the real thing in each state worth seeing, as PNG in `shots/`, 1200 px or wider, or a phone's portrait. Look at each one: no test masks, personal data or half-loaded screens. Never draw a fake screen; a chart without pictures gets the full width instead. Completion: every picture shows the state it will be labelled with.
4. **Write the storyboard.** Read [references/storyboard.md](references/storyboard.md), then write `storyboard.json`. Run `charts`. Completion: it reports no errors, each warning is fixed or accepted for a reason, and you have looked at every PNG in `out/charts/`.
5. **Record and build.** Run `voice build check`. They are heavy: use `on <host>`, here and in step 6, when the user keeps another machine for such work. Completion: at least 95% of the words are heard back, or you know why each missing one is a spelling, and no beat is reported as too short.
6. **Look, then render.** Open every contact sheet `check` names. In each frame the lit part, the picture's label and the caption must agree, and nothing may be cut off or overlap. Fix the storyboard or the chart, never `.work/`. Then run `render`, in the background, and look at the sheet it makes. Completion: `render` reports no errors and its sheet matches the storyboard.
7. **Deliver.** Show the film and the chart PNGs by absolute path. Say which voice and music it uses, what you checked, and that you read the sound back as text and have not heard it. Offer the file; never post or upload it. Delete `.work/` here and `~/.cache/arc-diagram-content/films/<film>` on the host once the user is happy. Completion: the user can play the film from your reply.
