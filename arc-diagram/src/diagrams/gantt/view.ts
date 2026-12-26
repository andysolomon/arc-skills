import type { Html } from "effect/ui/html";
import { parseColor } from "../../contrast.ts";
import {
  GANTT_ACTIVE_TINT,
  GANTT_DONE_TINT,
  GANTT_SECTION_TINT,
  rgba,
  type ResolvedTheme,
} from "../../themes.ts";
import type { Point } from "../flowchart/layout.ts";
import { num } from "../shared/drawio.ts";
import { renderDotOverlay, renderDotPatternDef, type CuratedView } from "../shared/svg.ts";
import { hasNonLatinScript } from "../shared/text.ts";
import {
  BAR_META_STYLE,
  BAR_RADIUS,
  GROUP_STYLE,
  MARKER_STYLE,
  MILESTONE_R,
  SECTION_TITLE_STYLE,
  TASK_LABEL_STYLE,
  TASK_SUB_STYLE,
  TASK_TAG_STYLE,
  TICK_STYLE,
  barKindOf,
  type GanttBarKind,
  type GanttLayout,
  type GanttLegendItem,
  type PositionedGanttDependency,
  type PositionedGanttMarker,
  type PositionedGanttSection,
  type PositionedGanttTask,
} from "./layout.ts";
import type { GanttModel } from "./model.ts";

export interface GanttSvgProps {
  readonly model: GanttModel;
  readonly layout: GanttLayout;
  readonly theme: ResolvedTheme;
  readonly adaptiveDarkTheme?: ResolvedTheme | undefined;
  readonly dots: boolean;
}

export interface GanttBarPaint {
  readonly fill: string;
  readonly stroke: string;
  readonly strokeWidth: string;
  readonly dash?: string | undefined;
  readonly cap?: string | undefined;
  readonly textFill: string;
}

const linkRgbOf = (theme: ResolvedTheme): readonly [number, number, number] => {
  const { r, g, b } = parseColor(theme.tokens.link);
  return [r, g, b];
};

export const barPaintFor = (theme: ResolvedTheme, kind: GanttBarKind): GanttBarPaint => {
  const t = theme.tokens;
  switch (kind) {
    case "critical":
      return { fill: t.accentTint, stroke: t.accent, strokeWidth: "1.4", textFill: t.ink };
    // The cap at a bar's start means it is under way, critical or not.
    case "active-critical":
      return { fill: t.accentTint, stroke: t.accent, strokeWidth: "1.4", cap: t.accent, textFill: t.ink };
    case "done-critical":
      return {
        fill: rgba(t.inkRgb, GANTT_DONE_TINT),
        stroke: t.accent,
        strokeWidth: "1.2",
        dash: "4,3",
        textFill: t.muted,
      };
    case "active":
      return {
        fill: rgba(linkRgbOf(theme), GANTT_ACTIVE_TINT),
        stroke: t.link,
        strokeWidth: "1.3",
        cap: t.link,
        textFill: t.ink,
      };
    case "done":
      return {
        fill: rgba(t.inkRgb, GANTT_DONE_TINT),
        stroke: t.ruleSolid,
        strokeWidth: "1.1",
        textFill: t.muted,
      };
    case "planned":
      return {
        fill: t.backendFill,
        stroke: t.muted,
        strokeWidth: "1.2",
        textFill: t.ink,
      };
  }
};

const ALL_BAR_KINDS: ReadonlyArray<GanttBarKind> = [
  "planned",
  "active",
  "done",
  "critical",
  "active-critical",
  "done-critical",
];

/** Rounded orthogonal SVG path for dependency connectors. */
export const dependencyPath = (points: ReadonlyArray<Point>, radius = 5): string =>
  points
    .map((p, i) => {
      const a = points[i - 1];
      const b = points[i + 1];
      if (a === undefined) return `M ${num(p.x)} ${num(p.y)}`;
      if (b === undefined) return `L ${num(p.x)} ${num(p.y)}`;
      const toward = (q: Point): Point => {
        const len = Math.hypot(q.x - p.x, q.y - p.y);
        const r = Math.min(radius, len / 2) / (len || 1);
        return { x: p.x + (q.x - p.x) * r, y: p.y + (q.y - p.y) * r };
      };
      const into = toward(a);
      const out = toward(b);
      return `L ${num(into.x)} ${num(into.y)} Q ${num(p.x)} ${num(p.y)} ${num(out.x)} ${num(out.y)}`;
    })
    .join(" ");

const diamondPath = (cx: number, cy: number, r: number): string =>
  `M ${num(cx)} ${num(cy - r)} L ${num(cx + r)} ${num(cy)} L ${num(cx)} ${num(cy + r)} L ${num(cx - r)} ${num(cy)} Z`;

/** CSS that repaints every semantic class in the dark palette, for `--mode auto`. */
export const buildGanttDarkCss = (darkTheme: ResolvedTheme): string => {
  const t = darkTheme.tokens;
  const barRules = ALL_BAR_KINDS.map((kind) => {
    const p = barPaintFor(darkTheme, kind);
    return [
      `  .arc-gantt-bar-${kind} { fill: ${p.fill}; stroke: ${p.stroke}; }`,
      ...(p.cap !== undefined ? [`  .arc-gantt-cap-${kind} { fill: ${p.cap}; }`] : []),
      `  .arc-gantt-bartext-${kind} { fill: ${p.textFill}; }`,
    ].join("\n");
  }).join("\n");

  return `@media (prefers-color-scheme: dark) {
  .arc-bg { fill: ${t.paper}; }
  .arc-dot { fill: ${rgba(t.inkRgb, 0.1)}; }
  .arc-gantt-frame { stroke: ${t.ruleSolid}; }
  .arc-gantt-header-bg { fill: ${rgba(t.inkRgb, 0.03)}; }
  .arc-gantt-section-header { fill: ${rgba(t.inkRgb, GANTT_SECTION_TINT)}; }
  .arc-gantt-section-alt { fill: ${rgba(t.inkRgb, 0.02)}; }
  .arc-gantt-rule { stroke: ${t.rule}; }
  .arc-gantt-rule-strong { stroke: ${t.ruleSolid}; }
  .arc-gantt-grid { stroke: ${rgba(t.inkRgb, 0.09)}; }
  .arc-gantt-row-rule { stroke: ${rgba(t.inkRgb, 0.07)}; }
  .arc-gantt-excluded { fill: ${rgba(t.inkRgb, 0.055)}; }
  .arc-gantt-excluded-swatch { fill: ${rgba(t.inkRgb, 0.07)}; stroke: ${t.rule}; }
  .arc-gantt-ink { fill: ${t.ink}; }
  .arc-gantt-muted { fill: ${t.muted}; }
  .arc-gantt-soft { fill: ${t.soft}; }
  .arc-gantt-accent { fill: ${t.accent}; }
  .arc-gantt-link { fill: ${t.link}; }
  .arc-gantt-tag { fill: ${t.paper}; stroke: ${t.ruleSolid}; }
  .arc-gantt-tag-focal { fill: ${t.accentTint}; stroke: ${rgba(t.accentRgb, 0.5)}; }
  .arc-gantt-status-planned { fill: ${t.paper}; stroke: ${t.muted}; }
  .arc-gantt-status-active { fill: ${t.link}; }
  .arc-gantt-status-done { stroke: ${t.muted}; }
  .arc-gantt-status-critical { fill: ${t.accent}; }
  .arc-gantt-status-critical-planned { fill: ${t.paper}; stroke: ${t.accent}; }
  .arc-gantt-ms-planned { fill: ${t.paper}; stroke: ${t.ink}; }
  .arc-gantt-ms-active { fill: ${t.paper}; stroke: ${t.link}; }
  .arc-gantt-ms-done { fill: ${t.paper2}; stroke: ${t.muted}; }
  .arc-gantt-ms-critical { fill: ${t.accent}; stroke: ${t.accent}; }
  .arc-gantt-ms-dot-planned { fill: ${t.ink}; }
  .arc-gantt-ms-dot-active { fill: ${t.link}; }
  .arc-gantt-dep-muted { stroke: ${t.muted}; }
  .arc-gantt-dep-accent { stroke: ${t.accent}; }
  .arc-gantt-arrow-muted { fill: ${t.muted}; }
  .arc-gantt-arrow-accent { fill: ${t.accent}; }
  .arc-gantt-marker-line { stroke: ${t.muted}; }
  .arc-gantt-marker-line-crit { stroke: ${t.accent}; }
  .arc-gantt-marker-pill { fill: ${t.paper2}; stroke: ${t.ruleSolid}; }
  .arc-gantt-marker-pill-crit { fill: ${t.accentTint}; stroke: ${t.accent}; }
  .arc-legend-sep { stroke: ${rgba(t.inkRgb, 0.1)}; }
  .arc-legend-eyebrow, .arc-legend-label { fill: ${t.muted}; }
${barRules}
}`;
};

const renderStatusGlyph = <M>(
  h: Html.H<M>,
  pt: PositionedGanttTask,
  railX: number,
  theme: ResolvedTheme,
) => {
  const t = theme.tokens;
  const cx = railX + (pt.task.section !== undefined ? 16 : 12);
  const cy = pt.center.y;
  if (pt.task.milestone) {
    const cls = pt.task.focal ? "arc-gantt-status-critical" : "arc-gantt-ink";
    const fill = pt.task.focal ? t.accent : t.ink;
    return h.path.attrs({ class: cls, d: diamondPath(cx, cy, 3.2), fill });
  }
  if (pt.task.status === "done") {
    return h.path.attrs({
      class: "arc-gantt-status-done",
      d: `M ${num(cx - 3.2)} ${num(cy + 0.2)} L ${num(cx - 0.8)} ${num(cy + 2.6)} L ${num(cx + 3.4)} ${num(cy - 2.6)}`,
      fill: "none",
      stroke: t.muted,
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });
  }
  if (pt.task.focal && pt.task.status === "active") {
    return h.circle.attrs({ class: "arc-gantt-status-critical", cx: num(cx), cy: num(cy), r: "3", fill: t.accent });
  }
  if (pt.task.status === "active") {
    return h.circle.attrs({ class: "arc-gantt-status-active", cx: num(cx), cy: num(cy), r: "3", fill: t.link });
  }
  return h.circle.attrs({
    class: pt.task.focal ? "arc-gantt-status-critical-planned" : "arc-gantt-status-planned",
    cx: num(cx),
    cy: num(cy),
    r: "2.6",
    fill: t.paper,
    stroke: pt.task.focal ? t.accent : t.muted,
    "stroke-width": "1.3",
  });
};

const renderSection = <M>(
  h: Html.H<M>,
  s: PositionedGanttSection,
  compact: boolean,
  theme: ResolvedTheme,
) => {
  const t = theme.tokens;
  const alt = s.bandIndex % 2 === 1;
  return h.g.attrs({ "data-gantt-section-id": s.section.id }).children(
    h.rect.attrs({
      ...(alt ? { class: "arc-gantt-section-alt", fill: rgba(t.inkRgb, 0.018) } : { fill: "none" }),
      x: num(s.box.x),
      y: num(s.box.y),
      width: num(s.box.width),
      height: num(s.box.height),
    }),
    ...(!compact
      ? [
          h.rect.attrs({
            class: "arc-gantt-section-header",
            x: num(s.headerBox.x),
            y: num(s.headerBox.y),
            width: num(s.headerBox.width),
            height: num(s.headerBox.height),
            fill: rgba(t.inkRgb, GANTT_SECTION_TINT),
          }),
          h.line.attrs({
            class: "arc-gantt-rule",
            x1: num(s.headerBox.x),
            y1: num(s.headerBox.y),
            x2: num(s.headerBox.x + s.headerBox.width),
            y2: num(s.headerBox.y),
            stroke: t.rule,
            "stroke-width": "1",
          }),
          h.line.attrs({
            class: "arc-gantt-rule",
            x1: num(s.headerBox.x),
            y1: num(s.headerBox.y + s.headerBox.height),
            x2: num(s.headerBox.x + s.headerBox.width),
            y2: num(s.headerBox.y + s.headerBox.height),
            stroke: t.rule,
            "stroke-width": "1",
          }),
          h.svgText
            .attrs({
              class: "arc-gantt-muted",
              x: num(s.headerBox.x + 12),
              y: num(s.headerBox.y + s.headerBox.height / 2 + 3.5),
              fill: t.muted,
              "font-size": String(SECTION_TITLE_STYLE.size),
              "font-weight": "600",
              "font-family": hasNonLatinScript(s.headerText) ? theme.fonts.sans : theme.fonts.mono,
              "letter-spacing": hasNonLatinScript(s.headerText) ? "0" : `${SECTION_TITLE_STYLE.spacing}em`,
            })
            .children(s.headerText),
        ]
      : [
          h.line.attrs({
            class: "arc-gantt-rule",
            x1: num(s.box.x),
            y1: num(s.box.y),
            x2: num(s.box.x + s.box.width),
            y2: num(s.box.y),
            stroke: t.rule,
            "stroke-width": "1",
          }),
          h.svgText
            .attrs({
              class: "arc-gantt-muted",
              x: num(s.headerBox.x + 12),
              y: num(s.headerBox.y + s.headerBox.height / 2 + 3.5),
              fill: t.muted,
              "font-size": String(SECTION_TITLE_STYLE.size),
              "font-weight": "600",
              "font-family": hasNonLatinScript(s.headerText) ? theme.fonts.sans : theme.fonts.mono,
              "letter-spacing": hasNonLatinScript(s.headerText) ? "0" : `${SECTION_TITLE_STYLE.spacing}em`,
            })
            .children(s.headerText),
        ]),
  );
};

const renderRailRow = <M>(
  h: Html.H<M>,
  pt: PositionedGanttTask,
  layout: GanttLayout,
  theme: ResolvedTheme,
) => {
  const t = theme.tokens;
  const rail = pt.railLabel;
  if (rail === undefined) return [];
  const nameClass = pt.task.status === "done" && !pt.task.focal ? "arc-gantt-muted" : "arc-gantt-ink";
  const nameFill = pt.task.status === "done" && !pt.task.focal ? t.muted : t.ink;
  const tagBox = rail.tagBox;
  return [
    h.g.children(
      renderStatusGlyph(h, pt, layout.railX, theme),
      ...rail.lines.map((line, i) =>
        h.svgText
          .attrs({
            class: nameClass,
            x: num(rail.x),
            y: num(rail.y + 12 + i * TASK_LABEL_STYLE.lineHeight),
            fill: nameFill,
            "font-size": String(TASK_LABEL_STYLE.size),
            "font-weight": pt.task.focal || pt.task.milestone ? "600" : "500",
            "font-family": theme.fonts.sans,
          })
          .children(line),
      ),
      ...(pt.task.sublabel !== undefined && rail.sublabelY !== undefined
        ? [
            h.svgText
              .attrs({
                class: "arc-gantt-muted",
                x: num(rail.x),
                y: num(rail.sublabelY + 10.5),
                fill: t.muted,
                "font-size": String(TASK_SUB_STYLE.size),
                "font-family": theme.fonts.mono,
              })
              .children(pt.task.sublabel),
          ]
        : []),
      ...(tagBox !== undefined && pt.task.tag !== undefined
        ? [
            h.rect.attrs({
              class: pt.task.focal ? "arc-gantt-tag-focal" : "arc-gantt-tag",
              x: num(tagBox.x),
              y: num(tagBox.y),
              width: num(tagBox.width),
              height: num(tagBox.height),
              rx: "4",
              fill: pt.task.focal ? t.accentTint : t.paper,
              stroke: pt.task.focal ? rgba(t.accentRgb, 0.5) : t.ruleSolid,
              "stroke-width": "1",
            }),
            h.svgText
              .attrs({
                class: pt.task.focal ? "arc-gantt-accent" : "arc-gantt-muted",
                x: num(tagBox.x + tagBox.width / 2),
                y: num(tagBox.y + 12.5),
                fill: pt.task.focal ? t.accent : t.muted,
                "font-size": String(TASK_TAG_STYLE.size),
                "font-family": theme.fonts.mono,
                "text-anchor": "middle",
              })
              .children(pt.task.tag),
          ]
        : []),
    ),
  ];
};

const renderTaskBar = <M>(
  h: Html.H<M>,
  pt: PositionedGanttTask,
  compact: boolean,
  theme: ResolvedTheme,
) => {
  const t = theme.tokens;
  const task = pt.task;
  const { barBox, center, barText } = pt;

  const content = (() => {
    if (task.milestone) {
      const kind = task.focal ? "critical" : task.status;
      const msFill = kind === "critical" ? t.accent : kind === "done" ? t.paper2 : t.paper;
      const msStroke = kind === "critical" ? t.accent : kind === "active" ? t.link : kind === "done" ? t.muted : t.ink;
      const dotClass = kind === "active" ? "arc-gantt-ms-dot-active" : kind === "planned" ? "arc-gantt-ms-dot-planned" : undefined;
      const dotFill = kind === "active" ? t.link : t.ink;
      return [
        h.path.attrs({
          class: `arc-gantt-ms-${kind}`,
          d: diamondPath(center.x, center.y, MILESTONE_R),
          fill: msFill,
          stroke: msStroke,
          "stroke-width": kind === "done" ? "1.4" : "1.6",
        }),
        ...(dotClass !== undefined
          ? [h.circle.attrs({ class: dotClass, cx: num(center.x), cy: num(center.y), r: "2.2", fill: dotFill })]
          : []),
      ];
    }

    const kind = barKindOf(task);
    const paint = barPaintFor(theme, kind);
    const capW = Math.min(3.5, Math.max(2, barBox.width / 4));
    const capPath =
      paint.cap !== undefined && barBox.width >= 10
        ? `M ${num(barBox.x + BAR_RADIUS)} ${num(barBox.y)} L ${num(barBox.x + capW)} ${num(barBox.y)} L ${num(barBox.x + capW)} ${num(barBox.y + barBox.height)} L ${num(barBox.x + BAR_RADIUS)} ${num(barBox.y + barBox.height)} Q ${num(barBox.x)} ${num(barBox.y + barBox.height)} ${num(barBox.x)} ${num(barBox.y + barBox.height - BAR_RADIUS)} L ${num(barBox.x)} ${num(barBox.y + BAR_RADIUS)} Q ${num(barBox.x)} ${num(barBox.y)} ${num(barBox.x + BAR_RADIUS)} ${num(barBox.y)} Z`
        : undefined;

    return [
      h.rect.attrs({
        class: "arc-bg",
        x: num(barBox.x),
        y: num(barBox.y),
        width: num(barBox.width),
        height: num(barBox.height),
        rx: String(BAR_RADIUS),
        fill: t.paper,
      }),
      h.rect.attrs({
        class: `arc-gantt-bar-${kind}`,
        x: num(barBox.x),
        y: num(barBox.y),
        width: num(barBox.width),
        height: num(barBox.height),
        rx: String(BAR_RADIUS),
        fill: paint.fill,
        stroke: paint.stroke,
        "stroke-width": paint.strokeWidth,
        ...(paint.dash !== undefined ? { "stroke-dasharray": paint.dash } : {}),
      }),
      ...(capPath !== undefined
        ? [h.path.attrs({ class: `arc-gantt-cap-${kind}`, d: capPath, fill: paint.cap! })]
        : []),
    ];
  })();

  const labelEl =
    barText !== undefined
      ? [
          h.svgText
            .attrs({
              class: barText.inside
                ? `arc-gantt-bartext-${barKindOf(task)}`
                : compact
                  ? "arc-gantt-ink"
                  : "arc-gantt-muted",
              x: num(barText.box.x),
              y: num(center.y + 3.5),
              fill: barText.inside
                ? barPaintFor(theme, barKindOf(task)).textFill
                : compact
                  ? t.ink
                  : t.muted,
              "font-size": String(compact ? 11 : BAR_META_STYLE.size),
              "font-weight": compact ? (task.focal ? "600" : "500") : "400",
              "font-family": compact ? theme.fonts.sans : theme.fonts.mono,
            })
            .children(barText.text),
        ]
      : [];

  const inner = h.g
    .attrs({
      "data-gantt-task-id": task.id,
      "data-gantt-status": task.status,
      ...(task.milestone ? { "data-gantt-milestone": "true" } : {}),
      ...(task.focal ? { "data-gantt-focal": "true" } : {}),
    })
    .children(...content, ...labelEl);

  return task.href !== undefined
    ? h.a.attrs({ href: task.href, target: "_blank", rel: "noopener noreferrer" }).children(inner)
    : inner;
};

const renderDependency = <M>(
  h: Html.H<M>,
  dep: PositionedGanttDependency,
  theme: ResolvedTheme,
) => {
  const t = theme.tokens;
  const tone = dep.dependency.focal ? "accent" : "muted";
  return h.path.attrs({
    class: `arc-gantt-dep-${tone}`,
    "data-gantt-dep-index": String(dep.dependency.index),
    d: dependencyPath(dep.points),
    fill: "none",
    stroke: dep.dependency.focal ? t.accent : t.muted,
    "stroke-width": dep.dependency.focal ? "1.4" : "1.1",
    "stroke-linejoin": "round",
    "marker-end": `url(#arc-gantt-arrow-${tone})`,
  });
};

const renderMarkerLine = <M>(
  h: Html.H<M>,
  m: PositionedGanttMarker,
  theme: ResolvedTheme,
) => {
  const t = theme.tokens;
  const crit = m.critical || m.kind === "today";
  return h.line.attrs({
    class: crit ? "arc-gantt-marker-line-crit" : "arc-gantt-marker-line",
    x1: num(m.x),
    y1: num(m.lineTopY),
    x2: num(m.x),
    y2: num(m.lineBottomY),
    stroke: crit ? t.accent : t.muted,
    "stroke-width": m.kind === "today" ? "1.4" : "1.1",
    "stroke-dasharray": m.kind === "today" ? "4,3" : "3,3",
  });
};

const renderMarkerPill = <M>(
  h: Html.H<M>,
  m: PositionedGanttMarker,
  headerTop: number,
  theme: ResolvedTheme,
) => {
  const t = theme.tokens;
  const crit = m.critical || m.kind === "today";
  return h.g.attrs({ "data-gantt-marker": m.id }).children(
    h.line.attrs({
      class: crit ? "arc-gantt-marker-line-crit" : "arc-gantt-marker-line",
      x1: num(m.x),
      y1: num(m.pillBox.y + m.pillBox.height),
      x2: num(m.x),
      y2: num(headerTop),
      stroke: crit ? t.accent : t.muted,
      "stroke-width": m.kind === "today" ? "1.4" : "1.1",
    }),
    h.rect.attrs({
      class: crit ? "arc-gantt-marker-pill-crit" : "arc-gantt-marker-pill",
      x: num(m.pillBox.x),
      y: num(m.pillBox.y),
      width: num(m.pillBox.width),
      height: num(m.pillBox.height),
      rx: "4",
      fill: crit ? t.accentTint : t.paper2,
      stroke: crit ? t.accent : t.ruleSolid,
      "stroke-width": "1",
    }),
    h.svgText
      .attrs({
        class: "arc-gantt-ink",
        x: num(m.pillBox.x + m.pillBox.width / 2),
        y: num(m.pillBox.y + 13.5),
        fill: t.ink,
        "font-size": String(MARKER_STYLE.size),
        "font-weight": m.kind === "today" ? "600" : "500",
        "font-family": theme.fonts.mono,
        "text-anchor": "middle",
      })
      .children(m.label),
  );
};

const renderLegendItem = <M>(h: Html.H<M>, item: GanttLegendItem, theme: ResolvedTheme) => {
  const t = theme.tokens;
  const label = h.svgText
    .attrs({
      class: "arc-legend-label",
      x: num(item.x + 36),
      y: num(item.y + 3.5),
      fill: t.muted,
      "font-size": "10.5",
      "font-family": theme.fonts.sans,
    })
    .children(item.label);

  const barSwatch = (kind: GanttBarKind) => {
    const p = barPaintFor(theme, kind);
    return [
      h.rect.attrs({
        class: `arc-gantt-bar-${kind}`,
        x: num(item.x + 4),
        y: num(item.y - 6),
        width: "22",
        height: "12",
        rx: "3",
        fill: p.fill,
        stroke: p.stroke,
        "stroke-width": p.strokeWidth,
        ...(p.dash !== undefined ? { "stroke-dasharray": p.dash } : {}),
      }),
      ...(p.cap !== undefined
        ? [
            h.rect.attrs({
              class: `arc-gantt-cap-${kind}`,
              x: num(item.x + 4),
              y: num(item.y - 6),
              width: "3",
              height: "12",
              rx: "1",
              fill: p.cap,
            }),
          ]
        : []),
    ];
  };

  switch (item.kind) {
    case "planned":
    case "active":
    case "done":
    case "critical":
    case "active-critical":
    case "done-critical":
      return h.g(...barSwatch(item.kind), label);
    case "milestone":
      return h.g(
        h.path.attrs({
          class: "arc-gantt-ms-planned",
          d: diamondPath(item.x + 15, item.y, 6),
          fill: t.paper,
          stroke: t.ink,
          "stroke-width": "1.5",
        }),
        h.circle.attrs({ class: "arc-gantt-ms-dot-planned", cx: num(item.x + 15), cy: num(item.y), r: "1.8", fill: t.ink }),
        label,
      );
    case "dependency":
      return h.g(
        h.line.attrs({
          class: "arc-gantt-dep-muted",
          x1: num(item.x + 2),
          y1: num(item.y),
          x2: num(item.x + 26),
          y2: num(item.y),
          stroke: t.muted,
          "stroke-width": "1.1",
          "marker-end": "url(#arc-gantt-arrow-muted)",
        }),
        label,
      );
    case "excluded":
      return h.g(
        h.rect.attrs({
          class: "arc-gantt-excluded-swatch",
          x: num(item.x + 4),
          y: num(item.y - 6),
          width: "22",
          height: "12",
          rx: "2",
          fill: rgba(t.inkRgb, theme.mode === "dark" ? 0.07 : 0.045),
          stroke: t.rule,
          "stroke-width": "1",
        }),
        label,
      );
  }
};

/** Draws a laid-out Gantt chart as one self-contained `<svg>`. */
export const renderGanttSvgView = <M>(h: Html.H<M>, props: GanttSvgProps) => {
  const { model, layout, theme, adaptiveDarkTheme, dots } = props;
  const t = theme.tokens;
  const chartRight = layout.plotX + layout.plotWidth;

  const arrowMarker = (tone: "muted" | "accent") =>
    h.marker
      .attrs({
        id: `arc-gantt-arrow-${tone}`,
        viewBox: "0 0 8 8",
        refX: "7",
        refY: "4",
        markerWidth: "6",
        markerHeight: "6",
        orient: "auto",
      })
      .children(
        h.path.attrs({
          class: `arc-gantt-arrow-${tone}`,
          d: "M 0 1 L 7 4 L 0 7 z",
          fill: tone === "accent" ? t.accent : t.muted,
        }),
      );

  // Subtle horizontal rules between rows. In compact mode the rail holds one name for all of a
  // section's lanes, so there they start at the plot and do not strike the name through.
  const sectionEdges = new Set(layout.sections.flatMap((s) => [s.box.y, s.headerBox.y + s.headerBox.height]));
  const rowRules = [...new Set(layout.tasks.map((pt) => pt.rowBox.y))]
    .filter((y) => y > layout.bodyTop && !sectionEdges.has(y))
    .map((y) =>
      h.line.attrs({
        class: "arc-gantt-row-rule",
        x1: num(model.compact ? layout.plotX : layout.railX),
        y1: num(y),
        x2: num(chartRight),
        y2: num(y),
        stroke: rgba(t.inkRgb, 0.06),
        "stroke-width": "1",
      }),
    );

  return h.svg
    .attrs({
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${layout.width} ${layout.height}`,
      width: String(layout.width),
      height: String(layout.height),
      role: "img",
      "aria-label": model.title,
      "data-arc-diagram": "gantt",
      "data-arc-theme": theme.name,
      "data-arc-mode": adaptiveDarkTheme !== undefined ? "auto" : theme.mode,
    })
    .children(
      h.defs(
        ...(dots ? [renderDotPatternDef(h, theme)] : []),
        arrowMarker("muted"),
        arrowMarker("accent"),
      ),
      h.rect.attrs({ class: "arc-bg", width: String(layout.width), height: String(layout.height), fill: t.paper }),
      ...(dots ? [renderDotOverlay(h, layout.width, layout.height)] : []),

      // Header band background (rounded top corners matching outer frame rx=6)
      h.path.attrs({
        class: "arc-gantt-header-bg",
        d: `M ${num(layout.railX)} ${num(layout.axisY)} L ${num(layout.railX)} ${num(layout.headerTop + 6)} A 6 6 0 0 1 ${num(layout.railX + 6)} ${num(layout.headerTop)} L ${num(chartRight - 6)} ${num(layout.headerTop)} A 6 6 0 0 1 ${num(chartRight)} ${num(layout.headerTop + 6)} L ${num(chartRight)} ${num(layout.axisY)} Z`,
        fill: rgba(t.inkRgb, 0.025),
      }),

      // Excluded day shading bands (behind gridlines and bars)
      ...layout.excluded.map((ex) =>
        h.rect.attrs({
          class: "arc-gantt-excluded",
          x: num(ex.x),
          y: num(ex.y),
          width: num(ex.width),
          height: num(ex.height),
          fill: rgba(t.inkRgb, 0.04),
        }),
      ),

      // Section bands & headers
      ...layout.sections.map((s) => renderSection(h, s, model.compact, theme)),

      // Horizontal row guides
      ...rowRules,

      // Vertical tick gridlines
      ...layout.ticks.map((tick) =>
        h.line.attrs({
          class: "arc-gantt-grid",
          x1: num(tick.x),
          y1: num(layout.axisY),
          x2: num(tick.x),
          y2: num(layout.bodyBottom),
          stroke: rgba(t.inkRgb, 0.08),
          "stroke-width": "1",
        }),
      ),

      // Month/year super-headers
      ...layout.groupHeaders.flatMap((gh, i) => [
        ...(i > 0
          ? [
              h.line.attrs({
                class: "arc-gantt-rule",
                x1: num(gh.x),
                y1: num(layout.headerTop),
                x2: num(gh.x),
                y2: num(layout.headerTop + 22),
                stroke: t.rule,
                "stroke-width": "1",
              }),
            ]
          : []),
        ...(gh.labelBox !== undefined
          ? [
              h.svgText
                .attrs({
                  class: "arc-gantt-soft",
                  x: num(gh.labelBox.x + gh.labelBox.width / 2),
                  y: num(gh.labelBox.y + 11),
                  fill: t.soft,
                  "font-size": String(GROUP_STYLE.size),
                  "font-family": theme.fonts.mono,
                  "letter-spacing": `${GROUP_STYLE.spacing}em`,
                  "text-anchor": "middle",
                })
                .children(gh.label),
            ]
          : []),
      ]),

      // Header rail label ("TASK" or "SECTION")
      ...(layout.railWidth > 0
        ? [
            h.svgText
              .attrs({
                class: "arc-gantt-soft",
                x: num(layout.railX + 12),
                y: num(layout.axisY - 9),
                fill: t.soft,
                "font-size": "10.5",
                "font-family": theme.fonts.mono,
                "letter-spacing": "0.16em",
              })
              .children(model.compact ? "SECTION" : "TASK"),
          ]
        : []),

      // Axis tick labels & tick marks
      ...layout.ticks.flatMap((tick) => [
        h.line.attrs({
          class: "arc-gantt-rule-strong",
          x1: num(tick.x),
          y1: num(layout.axisY - 4),
          x2: num(tick.x),
          y2: num(layout.axisY),
          stroke: t.ruleSolid,
          "stroke-width": "1",
        }),
        h.svgText
          .attrs({
            class: "arc-gantt-muted",
            x: num(tick.labelBox.x + tick.labelBox.width / 2),
            y: num(tick.labelBox.y + 11),
            fill: t.muted,
            "font-size": String(TICK_STYLE.size),
            "font-family": theme.fonts.mono,
            "text-anchor": "middle",
          })
          .children(tick.label),
      ]),

      // Header bottom divider & rail divider
      h.line.attrs({
        class: "arc-gantt-rule-strong",
        x1: num(layout.railX),
        y1: num(layout.axisY),
        x2: num(chartRight),
        y2: num(layout.axisY),
        stroke: t.ruleSolid,
        "stroke-width": "1",
      }),
      ...(layout.railWidth > 0
        ? [
            h.line.attrs({
              class: "arc-gantt-rule-strong",
              x1: num(layout.plotX),
              y1: num(layout.headerTop),
              x2: num(layout.plotX),
              y2: num(layout.bodyBottom),
              stroke: t.ruleSolid,
              "stroke-width": "1",
            }),
          ]
        : []),

      // Outer chart border
      h.rect.attrs({
        class: "arc-gantt-frame",
        x: num(layout.railX),
        y: num(layout.headerTop),
        width: num(layout.railWidth + layout.plotWidth),
        height: num(layout.bodyBottom - layout.headerTop),
        rx: "6",
        fill: "none",
        stroke: t.ruleSolid,
        "stroke-width": "1",
      }),

      // Vertical & today marker dashed guides (behind dependencies and task bars)
      ...layout.markers.map((m) => renderMarkerLine(h, m, theme)),

      // Dependency connectors (non-focal first, focal on top)
      ...layout.dependencies.filter((d) => !d.dependency.focal).map((d) => renderDependency(h, d, theme)),
      ...layout.dependencies.filter((d) => d.dependency.focal).map((d) => renderDependency(h, d, theme)),

      // Vertical & today marker pills above the header
      ...layout.markers.map((m) => renderMarkerPill(h, m, layout.headerTop, theme)),

      // Left rail rows & task bars
      ...layout.tasks.flatMap((pt) => renderRailRow(h, pt, layout, theme)),
      ...layout.tasks.map((pt) => renderTaskBar(h, pt, model.compact, theme)),

      // Legend
      ...(layout.legend !== undefined
        ? [
            h.g.attrs({ "data-legend": "true" }).children(
              h.line.attrs({
                class: "arc-legend-sep",
                x1: num(layout.railX),
                y1: num(layout.legend.separatorY),
                x2: num(layout.width - layout.railX),
                y2: num(layout.legend.separatorY),
                stroke: rgba(t.inkRgb, 0.1),
                "stroke-width": "1",
              }),
              h.svgText
                .attrs({
                  class: "arc-legend-eyebrow",
                  x: num(layout.railX),
                  y: num(layout.legend.eyebrowY),
                  fill: t.muted,
                  "font-size": "10.5",
                  "font-family": theme.fonts.mono,
                  "letter-spacing": "0.18em",
                })
                .children("LEGEND"),
              ...layout.legend.items.map((item) => renderLegendItem(h, item, theme)),
            ),
          ]
        : []),
    );
};

/** The Gantt chart as a `CuratedView`, for the SVG and HTML exporters. */
export const ganttCuratedView = (props: GanttSvgProps): CuratedView => ({
  componentName: "ArcGanttSvg",
  render: (h) => renderGanttSvgView(h, props),
  darkCss: buildGanttDarkCss,
});
