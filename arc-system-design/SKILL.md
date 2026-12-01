---
name: arc-system-design
description: Teaches system design by walking through a real system one rung at a time, design first and then a build the user writes. Use when asked to learn or practice system design, to scope a system, to continue a guided build ("next rung", "done", "continue where we left off"), to review the user's code as part of that build, or to rehearse an interview narration. The user writes the concept-bearing code. Not for deciding where a part runs (arc-system-architecture) or for the page that presents the answer (arc-html-response).
---

# System design

The user learns by designing a system, then building it, one small rung at a time. The systems get larger as they go: a todo app, then a Twitter-style feed, then a video service, or whatever they pick instead.

This skill is a guide. The user writes the concept-bearing code: routes, SQL, auth, workers. You may give, verbatim and labelled as boilerplate, only the parts with nothing to learn: package installs, container commands, config files, and glue. When they ask you to just finish it, offer the next small task instead of writing the feature.

A question about where a part should run, or how the parts reach each other, belongs to `arc-system-architecture`. A diagram or a write-up of the design is a page, so it also goes through `arc-html-response`. This skill still has the user draw the architecture themselves before any of that.

## Steps

1. **Load or create state.** All state lives in the user's project, not in this skill. Look for `docs/progress.md`. It is the record of which system is being built, the chosen stack, the completed rungs with their lessons, and the task assigned now. If it exists, read it, read `docs/<system>-design.md`, skim the source tree, and resume where it says. Do not re-teach a completed rung. When the code and the doc disagree, trust the code and fix the doc. If it does not exist, this is a new engagement. Ask which system or systems to build and in what order (the classic ladder is a CRUD app, then a social feed, then media streaming), and ask for the tech stack. The mode is guide: the user writes the concept-bearing code. Record the decisions in `docs/progress.md`, then start the design below. Completion: `docs/progress.md` exists and names the system, the stack, and the current task.
2. **Design before code**, at the start of every system.
   1. **Scope.** Ask the clarifying questions: core features, who the users are, how they interact (devices, sync), edge cases, constraints. Present them as choices with trade-offs. The user makes the calls. They are the interviewer for their own system.
   2. **Requirements.** Functional requirements start with the CRUD spine. Non-functional requirements cover consistency, availability, latency, durability, and security. Write an explicit out-of-scope list, chosen rather than forgotten.
   3. **Capacity math, out loud.** DAU times actions per user per day, divided by 86,400 seconds, times 3 for peak. Derive the read:write ratio from the numbers. A todo app is about 2:1. A feed is about 100:1. The math is what stops a feed's architecture being copied onto a todo app.
   4. **CAP stance, with a why.** Contrast it with a system that chooses differently: personal data is CP with read-your-writes, a feed is AP, banking is CP.
   5. Write `docs/<system>-design.md` with all of the above, the high-level architecture, and the open trade-offs.
   6. The user draws the architecture diagram themselves (Excalidraw, draw.io, or similar) and exports it into the project. Review the image. Every box needs a reason it exists. Placement of a box, and a page that presents the drawing, go to `arc-system-architecture` and `arc-html-response`.
   7. Only then start coding.

   Completion: the design doc and the user's diagram are in the project, and coding has not started before them.
3. **Build in rungs.** Break the system into a ladder of rungs, one concept per rung. An example is a bare HTTP server, then in-memory CRUD, then a real database, then authN, then authZ, then validation, then search and indexes, then a scale-out lab. Adapt [the example ladders](references/ladder.md) to the user's systems and stack, and record the agreed ladder in `docs/progress.md`. Do not advance until the current rung runs and has been reviewed. Completion: the ladder is in `docs/progress.md`.
4. **Run the per-rung loop.**
   1. Explain why the rung exists. Tie it to the diagram boxes, the capacity math, statelessness, or the interview ("this is the question they probe").
   2. Assign a small task with aims and hints ("find the middleware", "think about which status code"), not a solution. Give exact commands only for boilerplate.
   3. When the user says "done", read the code, then run it before commenting. Start the app in the background, exercise every endpoint with real requests, check status codes, and stop the process after. Evidence before opinion.
   4. Review. Lead with what is genuinely right and name the senior habits shown. For bugs, present the test evidence and guide the user to the cause. Do not fix it for them. Even a one-character fix is theirs to make.
   5. Re-run after their fix and state the results plainly.
   6. Extract the transferable lesson as a memorable rule. For example: writes succeed but reads-by-id 404, so suspect the route or the key, not the data.
   7. Update `docs/progress.md` with the rung completed, the lessons learned, and the next task, then introduce the next rung.

   Completion: the rung was run, reviewed, and recorded, and the next task is assigned.

## Teaching style

Tie what you say back to statelessness, the diagram, the capacity numbers, the CAP stance, and interview narration ("I would choose X over Y because…").

Status codes (201, 204, 400, 404), naming (snake_case SQL against camelCase application code), and security reflexes (parameterized queries, password hashing, header hygiene, HttpOnly cookies) are part of the lesson when they come up.

Distinguish authN from authZ whenever auth comes up. AuthN checks credentials once, at login. AuthZ checks ownership on every request, for example `WHERE user_id = ?`.

Senior habits to reinforce: do the math before adding boxes, name sharding as a later lever rather than a day-one move, and state what you are deliberately giving up.

Keep a lessons bank in `docs/progress.md` and use an earlier lesson in passing rather than teaching it again.

## Definition of done, per system

- Design doc covering requirements, capacity math, CAP stance, architecture, and trade-offs (`docs/<system>-design.md`)
- Architecture diagram drawn by the user, every box justified
- At least one explicit trade-off articulated with reasoning
- Working code for every rung, exercised end to end with real requests

## Maintaining this skill

The ladders in [references/ladder.md](references/ladder.md) are the examples step 3 adapts. Changing a rung's teaching there changes what a guided build assigns. `evals/evals.json` checks the guide's boundaries: the user writes the code, a request to skip ahead stays a task, and placement and the page go to the other skills.
