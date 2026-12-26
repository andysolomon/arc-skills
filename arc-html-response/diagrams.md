# Diagrams

Read this when a figure is a `flow`, a `diagram` or a type the kit has no block for, or when the source is Mermaid, draw.io or Excalidraw.

**Save tokens:** don't read [components.html](components.html) or the scripts. `node <skill-dir>/scripts/component.ts <name>` prints one kit block; [template.html](template.html) already carries the diagram CSS below. If the skill's `node_modules` folder is missing, run `npm install` inside `<skill-dir>` once for the Effect tools.

- **A straight line of five steps or fewer, no forks:** the kit's `flow`. Wrap it in `steps` when each step needs its own explanation.
- **Anything else that Mermaid draws** (a fork, an architecture, a sequence, a state machine, a schema, a class diagram, a Gantt chart, a git graph): hand off to `arc-diagram` (`../arc-diagram/SKILL.md`). Read only its `references/<type>-spec.md` for the type you are drawing, then write valid Mermaid with `%% @arc` hints. For a flowchart:
  - **Main path:** accent the whole main request path, from its entry to its last node and every edge along it, with `%% @arc focal-node: A, B, C` and `%% @arc focal-edge: A->B, B->C` (up to four of each). Side branches stay plain.
  - **Tags:** a tag names the kind or shape (`tag=db`, `tag=svc`), not the node's name again; a tag that only repeats the name is left off.
  - **Before and after:** one `flowchart TB` with `%% @arc compare: before->after`, which lines up matching parts and marks each change, not two separate diagrams. `match` pairs a renamed part. Leave out focal hints there. Under it, list what was added, changed, replaced and removed, one line each: a reader who can't see the marks gets it from there.
  - **Legend:** name items in the reader's terms with `%% @arc legend "Dotted link"="Async"`, and drop one that explains nothing with `"Step"=""`. A comparison legend already names Added, Changed, Moved, Removed, Unchanged and the node kinds used (such as Optional); rename any that read oddly, e.g. `"Optional"="Unknown"`.
  - **Size:** the page column shows 696 px, and wider figures scroll sideways inside their box on phones. A chain of four or more is usually `TB`; a short branching flow, `LR`. Pick one direction and render once; only try the other if the figure is too wide or too tall.
  - **Build and check it in one command:** copy [template.html](template.html), write the Mermaid to `<stem>.mmd`, and put one slot where the figure goes:

    ```html
    <div class="dd-wrap" data-diagram="main"><!-- figure:main --></div>
    <p class="note dd-hint">Scroll sideways to see the whole diagram.</p>
    ```

    Then run (from anywhere; the skill folder's sibling `../arc-diagram` is found automatically, or pass `--arc-diagram <dir>`):

    ```sh
    node <skill-dir>/scripts/figure.ts <page.html> --diagram <stem>.mmd
    ```

    It renders with `--theme arc --mode auto --fonts system` (matches `tokens.css` light and dark), embeds the SVG into the slot with unique IDs (prefixed with the slot name; use a second slot `data-diagram="before"` for a second figure), sets `data-wide` and keyboard scrolling (`tabindex="0"`, `role="region"`), runs `lint.sh`, `check-layout.mjs` and `check-tokens.mjs`, and writes one combined 728 dark + 390 dark screenshot to `<page dir>/shots/sheet.png`. Read that PNG once to check labels, overlaps and clipping. Never hand-edit the generated SVG; edit the `.mmd` and run the command again. For a `gitGraph`, pass `-x <arc-diagram>/extensions/git-graph.ts` to the CLI yourself.
  - **Motion and steps:** `arc-diagram` outputs a static SVG. When a figure needs CSS `steps` (highlighting boxes and wires per step) or a `packet` riding a path, put the hand-drawn `diagram` shell in the slot instead, or run `node <skill-dir>/scripts/component.ts steps` for that block's CSS and markup; `scripted.md` covers strictly one step per click.
- **Numeric charts** (amounts, shares, numbers and time): `arc-diagram` skips numeric charts. Use `scripts/chart.mjs` for bars, grouped bars, line charts, donuts and unit grids. For a chart `chart.mjs` does not draw (such as a waterfall with negative deltas or a Sankey), build it in SVG inside `.dd-wrap` from the page tokens (680-wide viewBox, 10.5px+ mono labels, drop a mark rather than shrink type), check honesty rules (a waterfall's steps sum from start to end, a bar axis starts at zero), and put the raw numbers in `<details>` underneath. Put the headline answer in the first 340 px so phone readers see it without scrolling; a chart read left to right often ends on its answer, so write that answer in the takeaway note inside the first 340 px too.
- **Without `arc-diagram`** (missing Node 24 or dependencies, or a small custom figure): use the kit's `diagram` shell (`svg.dd` inside `.dd-wrap`) by hand. Start with `svg.dd.tall` when the flow can fold top to bottom: viewBox 340 wide, no text under 11px, so a phone shows all of it. Only when the shape can't fold (a sequence, a wide chart), use a 680-wide viewBox with `min-width: 680px` and put the focal node in the first 340 px. Either way: right-angle elbows, arrows drawn before boxes, a masked label on every branch, names in 13px sans 600 and mono only for technical sublabels (11px) and edge labels (10.5px capitals), one accent path, 9 nodes at most, a legend strip under `.rule` when two or more node or line kinds appear. Give the wrapper `data-diagram="main" data-wide="true" tabindex="0" role="region" aria-label="…"` and follow it with the `.dd-hint` line, then run `node <skill-dir>/scripts/figure.ts <page.html>` (no `--diagram`) to check and screenshot it.
- **Mermaid, draw.io, Excalidraw sources:** never embed Mermaid.js live or paste another renderer's raw layout. Render Mermaid sources with `arc-diagram`. For draw.io or Excalidraw sources, translate the structure to Mermaid and render with `arc-diagram` (or redraw in the `diagram` shell if it does not fit Mermaid), noting what was merged or dropped in the section text.
