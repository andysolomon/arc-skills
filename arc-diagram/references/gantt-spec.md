# Gantt chart specification

`gantt` sources are drawn curated: a left task rail beside a time-scaled plot, with section bands, status bars, milestones, weekend shading and dependency arrows.

## What is drawn

- Up to 60 tasks, in `section`s or not, in rows or `displayMode: compact` lanes.
- Dates in `dateFormat` (default `YYYY-MM-DD`), durations (`ms`, `s`, `m`, `h`, `d`, `w`, `M`, `y`), `after`, `until`, implicit chaining, `inclusiveEndDates`, `excludes` and `includes`.
- Planned, `active`, `done`, `crit`, `milestone` (diamond + date, at the middle of its duration) and `vert` (dashed rule + top pill). A cap at a bar's start means active.
- Durations as written: `4d` stays "4d" across an excluded weekend. A fixed end, which excluded days never push, shows its working days.
- Ticks by `axisFormat`, `tickInterval` and `weekday`, under month headers.
- Arrows for explicit `after`/`until` links, around bars and labels, accented on critical paths, `click <id> href`, `title`, `accTitle:` and `accDescr:`.

The legend names only the marks the chart uses.

## Annotations

- `%% @arc today: YYYY-MM-DD` draws a today line. There is none without it.
- `%% @arc focal-node: <id>` accents a task; `%% @arc focal-edge: <from>-><to>` accents a dependency.
- `%% @arc node <id> tag=<text> sub="<text>"` adds a tag pill or a sublabel.

```mermaid
gantt
  %% @arc today: 2026-04-15
  %% @arc node eng1 tag=API sub="2 engineers"
  dateFormat YYYY-MM-DD
  excludes weekends
  section Build
  Core API :crit, active, eng1, 2026-04-10, 7d
  Launch   :milestone, m1, after eng1, 0d
```

## What falls back to Mermaid

- Empty charts, cyclic dependencies and dates it cannot read.
- More than 60 tasks. Split the schedule.
- Custom CSS on `todayMarker`, unless `--engine curated` forces it.
