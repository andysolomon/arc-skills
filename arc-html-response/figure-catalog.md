# Figure catalog

Step 2 reads this whole file for every page. It lists all 52 visual types of the `diagram-design` skill (v2.6), grouped by what a claim is about, and the kit figures that have no diagram-design type. Choose from the full list every time, not from the few figures you remember: a budget that moved is a waterfall, not bars; a root cause is a fishbone, not a list; a migration is an architecture delta, not two paragraphs.

`dd:<slug>` names a diagram-design type. Its reference is `references/type-<slug>.md` in the diagram-design skill folder. `kit:<name>` names a kit block in [components.html](components.html). The lint reads the names from this file, so a figure plan can only name what is listed here.

## How to plan a figure

For each claim on the page:

1. **Say what the claim is about**, using the group headings below: amounts, shares, numbers against numbers, time, order and logic, systems, data, structure and place, people and work, causes and strategy. A claim can be about two.
2. **Shortlist three or more types from two or more groups.** Read every row of the groups the claim touches, then look across the rest for a closer fit. "Where the time went" could be `dd:waterfall`, `dd:bar`, `dd:treemap` or `kit:stacked`.
3. **Pick the one whose layout matches what the claim is mostly about.** diagram-design's rules of thumb apply: if a three-column table says the same thing, pick `kit:compare` or a plain table; if two types fit, pick the main axis; past the type's complexity budget, split it into an overview and a detail.
4. **Draw it the way the Drawn with column says.** A kit maker when there is one: it is already tokened, tested and animated. Otherwise diagram-design draws it inside the kit's `diagram` shell, under the overrides in [diagrams.md](diagrams.md). When diagram-design isn't installed, draw it by hand in the shell, or take the nearest kit figure and add `(fallback)` after the pick.
5. **Record it in the page** as the figure plan, an HTML comment right after `<main>`, one line per claim:

   ```html
   <!-- figure-plan
   claim: webpack takes 8x longer than esbuild | considered: dd:bar, dd:waterfall, kit:stacked | pick: dd:bar | hero
   claim: one spec causes every flake | considered: dd:unit-grid, kit:stats, dd:fishbone | pick: dd:unit-grid
   claim: the follow-ups | pick: none (a list of facts with no shape)
   -->
   ```

   `pick` is one of the names in `considered`, or `none` with its reason. One line is marked `hero`. A variant goes in brackets after the name (`dd:line (slopegraph)`). When the claim is about behaviour (a queue filling up, rules enforced, risk passed on, a lifecycle), diagram-design picks a semantic pattern first: add `| pattern: <name>` from its `references/semantic-patterns.md`. The lint checks the names, the shortlist, the pick and the hero.

## Amounts: how big, how much, which wins

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:bar` | X is bigger or faster than Y; one amount per category. The dumbbell variant shows two values per category (before and after, plan and actual) | `chart.mjs bars`, with `--then` in a `toggle` for before and after; a dumbbell: diagram-design |
| `dd:waterfall` | A start total becomes an end total through signed steps (a budget bridge, where the time went, headcount changes) | diagram-design |
| `dd:pyramid` | A ranked hierarchy, or how many drop off between the stages of a funnel | diagram-design |
| `dd:radar` | Several options scored on three to five criteria | diagram-design; often `kit:compare` reads better |
| `dd:polar` | One amount across categories that wrap round (hours of a day, months of a year) | diagram-design |

## Shares: how one whole splits

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:treemap` | A part of a whole where the relative sizes are the story; the marimekko variant splits two ways | diagram-design |
| `dd:sankey` | A quantity splits and merges across stages; a band's width is its amount | diagram-design |
| `dd:unit-grid` | One whole counted in equal units, up to 100 ("5 of 60 runs failed") | `chart.mjs units` |
| `dd:venn` | How two or three sets overlap | diagram-design |

## Numbers against numbers: patterns and spread

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:scatter` | Two variables move together, or don't. Bubble adds a third; beeswarm puts one dot per item on one axis; box plot gives each group's five-number summary | diagram-design |
| `dd:heatmap` | A value across two keys, such as day by hour | the kit's `heat`, with a `tip` per cell |
| `dd:quadrant` | Items placed on two axes to rank them (effort against impact) | diagram-design |

## Time: when, how long, what changed

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:line` | It changed over time. Slopegraph compares two moments; ridgeline shows one distribution per series; streamgraph shows shares over time; bump shows rank changes | `chart.mjs line` for a plain trend; the variants: diagram-design |
| `dd:timeline` | When things happened | the kit's `timeline` |
| `dd:gantt` | Tasks and phases on a calendar | diagram-design |
| `dd:schedule-network` | Which tasks wait on which, the critical path, and the slack | diagram-design |
| `dd:git-graph` | Branches, merges, releases, hotfixes and backports | diagram-design |

## Order and logic: how something runs

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:steps` | A short ordered method, numbered | the kit's `flow` for five steps or fewer with no fork, inside `steps` when each needs its own words; longer: diagram-design |
| `dd:flowchart` | Decisions with branches | diagram-design |
| `dd:sequence` | Messages between actors, in time order | diagram-design |
| `dd:state` | States, the transitions between them and their guards; a lifecycle with waits, retries and end states | diagram-design |
| `dd:swimlane` | A process that crosses teams, with its handoffs | diagram-design |
| `dd:process` | Several actors in turn, passing data along | diagram-design |
| `dd:loop` | A cycle that feeds itself: the last step feeds the first (a flywheel) | diagram-design |
| `dd:event-modeling` | Commands, the events they cause and the views they update, stage by stage | diagram-design |

## Systems: what runs where, and what talks to what

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:architecture` | The components and their connections, in one snapshot | diagram-design |
| `dd:architecture-delta` | How the topology changed: before and after, with a list of the changes | diagram-design; a `toggle` can switch between the two |
| `dd:it-state` | Today's IT landscape, by department or phase (the before picture) | diagram-design |
| `dd:high-level` | An end-to-end data stack on a cluster | diagram-design |
| `dd:deployment` | Where the software runs: zones, hosts, replicas, ports | diagram-design |
| `dd:dependency` | What depends on what, with fan-in and cycles a tree can't show; the arc variant puts nodes on a line | diagram-design |
| `dd:layers` | Stacked levels of abstraction, or controls grouped by where they are enforced | diagram-design |

## Data: its shape and how it moves

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:er` | Entities, their fields and their relationships | diagram-design |
| `dd:db-schema` | Physical tables: SQL types, keys, indexes, column-level foreign keys | diagram-design |
| `dd:uml-class` | Classes with their operations, inheritance and composition | diagram-design |
| `dd:data-flow` | Who does what to the data at each step | diagram-design |
| `dd:medallion` | Storage tiers by data quality, with who may read each | diagram-design |
| `dd:dp-integration` | A data platform's sources, core and consumers | diagram-design |
| `dd:dp-security-matrix` | Which role may do what to which component | diagram-design; a small one may be a table |

## Structure and place: what contains what

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:tree` | Parents and children; a breakdown into parts | diagram-design |
| `dd:org-chart` | Who owns, reports to or escalates to whom (people, teams or agents) | diagram-design |
| `dd:nested` | A hierarchy shown by containment or scope | diagram-design |
| `dd:exploded` | The parts of one object pulled apart along one axis (a teardown, an assembly order) | diagram-design |
| `dd:axonometric-plan` | One floor or site seen from above at an angle | diagram-design |

## People and work: what people do and plan

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:journey` | What a person does across the stages of an experience, and how it feels | diagram-design |
| `dd:service-blueprint` | What the customer sees against what the service does out of sight | diagram-design |
| `dd:story-map` | A user's steps as a backbone, sliced into releases | diagram-design |
| `dd:kanban` | Work in progress by state, with limits and blocked items | diagram-design |
| `dd:requirement-traceability` | Requirements linked to design and tests, with the gaps shown | diagram-design |

## Causes and strategy

| Type | The claim it proves | Drawn with |
|---|---|---|
| `dd:fishbone` | The causes of one effect, by category (a root-cause analysis) | diagram-design |
| `dd:wardley` | A value chain against how mature each part is: what to build, what to buy, what is moving | diagram-design |
| `dd:sbgn` | A biological process as a graph of species and processes | diagram-design |

## Kit figures with no diagram-design type

| Type | The claim it proves |
|---|---|
| `kit:stats` | A headline number, with its denominator or its unit |
| `kit:donut` | One share is the headline |
| `kit:stacked` | How one whole splits into up to four parts, across a few rows |
| `kit:compare` | Options against criteria (a table) |
| `kit:findings` | Review or audit results |
| `kit:changes` | The files the work touched |
| `kit:decisions` | A choice the user must make |
| `kit:tabs` | Views of one thing |
| `kit:details` | Raw data and evidence |
| `kit:hairline` | An illustration (opt-in, [illustrations.md](illustrations.md)) |
| `kit:spot` | An illustration card (opt-in, [illustrations.md](illustrations.md)) |
| `kit:stage` | A product UI still (opt-in, [stills.md](stills.md)) |
