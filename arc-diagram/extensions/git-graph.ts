/**
 * Draws Mermaid's `gitGraph`: a lane for each branch, and time from left to right.
 *
 * An extension like any other, with nothing in it that isn't an export of `arc-diagram`. Pass it
 * with `--extension`, or link it into `~/.config/arc-diagram/extensions/` to have it on every run.
 */
import { Effect } from "effect";
import {
  boldTextWidth,
  CuratedRenderUnsupportedError,
  decodeEntities,
  escapeXml,
  estimateTextWidth,
  MONO,
  mxFile,
  mxPoint,
  num,
  renderDotOverlay,
  renderDotPatternDef,
  rgba,
  SANS,
  selectorOf,
  snap4,
  solidOver,
  TextScene,
  wrapWords,
  type DiagramParts,
  type Drawing,
  type DrawRequest,
  type Extension,
  type Glyph,
  type Point,
  type Rect,
  type ResolvedTheme,
} from "arc-diagram";

// ---------------------------------------------------------------- what Mermaid's parser gives

type CommitType = "NORMAL" | "REVERSE" | "HIGHLIGHT" | "MERGE" | "CHERRY_PICK";

export interface GitModel {
  readonly direction: "LR" | "TB" | "BT";
  /** In the order they were made. */
  readonly commits: ReadonlyArray<{
    readonly id: string;
    /** Whether the source gave the id. Mermaid makes one up otherwise. */
    readonly customId: boolean;
    readonly message: string;
    readonly type: CommitType;
    readonly tags: ReadonlyArray<string>;
    /** The commit before it, then the one merged or picked. */
    readonly parents: ReadonlyArray<string>;
    readonly branch: string;
  }>;
  readonly branches: ReadonlyArray<{ readonly name: string; readonly order: number }>;
  readonly accTitle?: string;
}

// ---------------------------------------------------------------- layout

const MARGIN = 48;
/** Reach of the largest mark around its commit's point. */
const MARK = 10;
const NAME = { size: 12, lineHeight: 16, chars: 18 };
const SUB = { size: 10, lineHeight: 14 };
const TAG = { size: 10, height: 18, pad: 7, gap: 4 };
const BRANCH = { size: 11, height: 24, pad: 10 };
const CORNER = 10;

export interface PlacedCommit {
  readonly id: string;
  readonly type: CommitType;
  readonly at: Point;
  /** The text beside it, from the top down, each line centered on the commit. */
  readonly lines: ReadonlyArray<{ readonly kind: "name" | "sub" | "tag"; readonly text: string; readonly box: Rect }>;
  /** Around the mark and its text. */
  readonly box: Rect;
}

export interface PlacedLink {
  readonly from: string;
  readonly to: string;
  readonly kind: "next" | "branch" | "merge" | "pick";
  readonly points: ReadonlyArray<Point>;
}

export interface PlacedBranch {
  readonly name: string;
  readonly y: number;
  readonly box: Rect;
}

export interface GitLayout {
  readonly width: number;
  readonly height: number;
  readonly commits: ReadonlyArray<PlacedCommit>;
  readonly links: ReadonlyArray<PlacedLink>;
  /** Empty when the source hides them. */
  readonly branches: ReadonlyArray<PlacedBranch>;
  /** Where each branch's faint line starts and ends. */
  readonly guides: { readonly from: number; readonly to: number };
  readonly legend: { readonly y: number; readonly items: ReadonlyArray<{ readonly mark: LegendMark; readonly label: string; readonly at: Point }> } | undefined;
}

type LegendMark = CommitType | "TAG";
const LEGEND: ReadonlyArray<readonly [LegendMark, string]> = [
  ["NORMAL", "Commit"],
  ["MERGE", "Merge"],
  ["CHERRY_PICK", "Cherry-pick"],
  ["REVERSE", "Revert"],
  ["HIGHLIGHT", "Highlight"],
  ["TAG", "Tag"],
];

export interface GitOptions {
  readonly showLegend?: boolean | undefined;
  readonly showBranches?: boolean | undefined;
  readonly showCommitLabel?: boolean | undefined;
}

/**
 * Every commit has a column of its own, wide enough for its text, and a gap after it. A line to a
 * new branch goes down through the gap after the commit it leaves, and a merge comes in along the
 * column of the commit it makes. So no line runs along another's, through a commit or over text.
 */
export const layoutGitGraph = (model: GitModel, options: GitOptions = {}): GitLayout => {
  const lanes = [...model.branches].sort((a, b) => a.order - b.order).map((b) => b.name);
  const laneOf = new Map(lanes.map((name, i) => [name, i]));
  const column = new Map(model.commits.map((c, i) => [c.id, i]));

  // ---- the links, and the side of its commit each one comes in from
  const links = model.commits.flatMap((c, to) =>
    c.parents.flatMap((parent, nth) => {
      const from = column.get(parent);
      if (from === undefined || from >= to) return [];
      const [a, b] = [laneOf.get(model.commits[from]!.branch)!, laneOf.get(c.branch)!];
      const kind: PlacedLink["kind"] = nth > 0 ? (c.type === "CHERRY_PICK" ? "pick" : "merge") : a === b ? "next" : "branch";
      // A commit picked from the middle of a branch: its line can't follow the branch, where it would look like the later commits
      const aside = nth > 0 && (a === b || model.commits.some((other, i) => i > from && i < to && other.branch === model.commits[from]!.branch));
      return [{ from, to, a, b, kind, aside }];
    }),
  );
  const fromAbove = new Set(links.filter((l) => l.kind !== "next" && l.kind !== "branch" && l.a < l.b).map((l) => l.to));

  // ---- text
  // Mermaid writes a message for each merge and pick itself, which the lines already say
  const messageOf = (c: GitModel["commits"][number]): string => (/^(merged branch|cherry-picked) /.test(c.message) ? "" : decodeEntities(c.message));
  const nameOf = (c: GitModel["commits"][number]): string => (c.customId ? decodeEntities(c.id) : messageOf(c));
  const text = model.commits.map((c) => {
    const [message, name] = [messageOf(c), nameOf(c)];
    const shown = options.showCommitLabel !== false;
    const source = c.type === "CHERRY_PICK" ? column.get(c.parents[1] ?? "") : undefined;
    const picked = source === undefined ? "" : nameOf(model.commits[source]!);
    const names = shown && name !== "" ? wrapWords(name, NAME.chars) : [];
    const subs = shown
      ? [
          ...(c.customId && message !== "" ? wrapWords(message, 24) : []),
          ...(picked !== "" ? wrapWords(`from ${picked}`, 24) : []),
        ]
      : [];
    return [
      ...c.tags.filter((t) => c.type !== "CHERRY_PICK" || !t.startsWith("cherry-pick:")).map((t) => ({ kind: "tag" as const, text: decodeEntities(t) })),
      ...names.map((t) => ({ kind: "name" as const, text: t })),
      ...subs.map((t) => ({ kind: "sub" as const, text: t })),
    ].map((l) => ({
      ...l,
      width:
        l.kind === "name"
          ? boldTextWidth(l.text, NAME.size)
          : estimateTextWidth(l.text, l.kind === "sub" ? SUB.size : TAG.size, 0.62) + (l.kind === "tag" ? 2 * TAG.pad : 0),
      height: l.kind === "name" ? NAME.lineHeight : l.kind === "sub" ? SUB.lineHeight : TAG.height + TAG.gap,
    }));
  });
  const textHeight = (i: number): number => text[i]!.reduce((sum, l) => sum + l.height, 0);

  // ---- columns
  const showBranches = options.showBranches !== false;
  const branchWidth = (name: string): number => snap4(estimateTextWidth(name, BRANCH.size, 0.62) + 2 * BRANCH.pad);
  const start = MARGIN + (showBranches ? Math.max(0, ...lanes.map((l) => branchWidth(decodeEntities(l)))) + 24 : 0);
  const half = text.map((lines) => snap4(Math.max(MARK, ...lines.map((l) => l.width / 2))));
  const xs: Array<number> = [];
  half.forEach((h, i) => xs.push(i === 0 ? start + h : xs[i - 1]! + Math.max(56, half[i - 1]! + 24 + h)));
  /** The middle of the gap after a column, which no text or commit reaches. */
  const after = (i: number): number => (xs[i]! + half[i]! + xs[i + 1]! - half[i + 1]!) / 2;

  // ---- lanes: text goes over its commit, or under when a line comes in from above
  const asides = links.filter((l) => l.aside);
  const above = lanes.map(() => MARK);
  const below = lanes.map(() => MARK);
  model.commits.forEach((c, i) => {
    const lane = laneOf.get(c.branch)!;
    const side = fromAbove.has(i) ? below : above;
    if (text[i]!.length > 0) side[lane] = Math.max(side[lane]!, MARK + 6 + textHeight(i));
  });
  const channels = new Map(asides.map((l) => [l, 0]));
  for (const l of asides) {
    below[l.a]! += 12;
    channels.set(l, below[l.a]!);
  }
  const ys: Array<number> = [];
  lanes.forEach((_, i) => ys.push(i === 0 ? snap4(MARGIN + above[0]!) : ys[i - 1]! + snap4(Math.max(64, below[i - 1]! + 20 + above[i]!))));

  // ---- commits
  const commits = model.commits.map((c, i): PlacedCommit => {
    const at = { x: xs[i]!, y: ys[laneOf.get(c.branch)!]! };
    let y = fromAbove.has(i) ? at.y + MARK + 6 : at.y - MARK - 6 - textHeight(i);
    const lines = text[i]!.map(({ kind, text, width, height }) => {
      const box = { x: at.x - width / 2, y, width, height: kind === "tag" ? TAG.height : height };
      y += height;
      return { kind, text, box };
    });
    const boxes = [{ x: at.x - MARK, y: at.y - MARK, width: 2 * MARK, height: 2 * MARK }, ...lines.map((l) => l.box)];
    const left = Math.min(...boxes.map((b) => b.x));
    const top = Math.min(...boxes.map((b) => b.y));
    const box = { x: left, y: top, width: Math.max(...boxes.map((b) => b.x + b.width)) - left, height: Math.max(...boxes.map((b) => b.y + b.height)) - top };
    return { id: c.id, type: c.type, at, lines, box };
  });

  const placedLinks = links.map((l): PlacedLink => {
    const [p, q] = [commits[l.from]!.at, commits[l.to]!.at];
    const points = ((): ReadonlyArray<Point> => {
      if (l.kind === "next") return [p, q];
      if (l.kind === "branch") return [p, { x: after(l.from), y: p.y }, { x: after(l.from), y: q.y }, q];
      if (!l.aside) return [p, { x: q.x, y: p.y }, q];
      const y = p.y + channels.get(l)!;
      // Straight down, a merge's own line or its text may be in the way
      const down = links.some((k) => k.to === l.from && (k.kind === "merge" || k.kind === "pick")) ? [{ x: after(l.from), y: p.y }, { x: after(l.from), y }] : [{ x: p.x, y }];
      return [p, ...down, { x: q.x, y }, q];
    })();
    return { from: commits[l.from]!.id, to: commits[l.to]!.id, kind: l.kind, points };
  });

  // ---- canvas and legend
  const right = Math.max(start, ...commits.map((c, i) => c.at.x + half[i]!));
  let width = snap4(right + MARGIN);
  let height = snap4((ys.at(-1) ?? MARGIN) + (below.at(-1) ?? 0) + MARGIN);
  const used = new Set<LegendMark>([...model.commits.map((c) => c.type), ...(text.some((t) => t.some((l) => l.kind === "tag")) ? (["TAG"] as const) : [])]);
  const entries = LEGEND.filter(([mark]) => used.has(mark));
  let legend: GitLayout["legend"];
  if (options.showLegend !== false && entries.length > 1) {
    const y = height - 16;
    width = Math.max(width, 420);
    let at = { x: MARGIN, y: y + 40 };
    const items = entries.map(([mark, label]) => {
      const itemWidth = snap4(44 + estimateTextWidth(label, 9, 0.62) + 28);
      if (at.x > MARGIN && at.x + itemWidth > width - MARGIN + 28) at = { x: MARGIN, y: at.y + 28 };
      const item = { mark, label, at };
      at = { x: at.x + itemWidth, y: at.y };
      return item;
    });
    height = snap4(at.y + 32);
    legend = { y, items };
  }
  return {
    width,
    height,
    commits,
    links: placedLinks,
    branches: showBranches
      ? lanes.map((name, i) => ({ name, y: ys[i]!, box: { x: MARGIN, y: ys[i]! - BRANCH.height / 2, width: branchWidth(decodeEntities(name)), height: BRANCH.height } }))
      : [],
    guides: { from: start - 24, to: right },
    legend,
  };
};

// ---------------------------------------------------------------- drawing

const PICKED = "4,3";

/** The path through some points, with its corners rounded. */
const rounded = (points: ReadonlyArray<Point>): string =>
  points
    .map((p, i) => {
      const [a, b] = [points[i - 1], points[i + 1]];
      if (a === undefined) return `M ${num(p.x)} ${num(p.y)}`;
      if (b === undefined) return `L ${num(p.x)} ${num(p.y)}`;
      const toward = (q: Point): Point => {
        const length = Math.hypot(q.x - p.x, q.y - p.y);
        const r = Math.min(CORNER, length / 2) / (length || 1);
        return { x: p.x + (q.x - p.x) * r, y: p.y + (q.y - p.y) * r };
      };
      const [into, out] = [toward(a), toward(b)];
      return `L ${num(into.x)} ${num(into.y)} Q ${num(p.x)} ${num(p.y)} ${num(out.x)} ${num(out.y)}`;
    })
    .join(" ");

const view = (layout: GitLayout, title: string, { theme, adaptiveDarkTheme, dots }: DrawRequest) => {
  const t = theme.tokens;
  type H = Parameters<Drawing["view"]["render"]>[0];

  const mark = (h: H, type: LegendMark, { x, y }: Point) => {
    const circle = (r: number, look: Readonly<Record<string, string>>) => h.circle.attrs({ cx: num(x), cy: num(y), r: num(r), ...look });
    const hollow = { class: "git-hollow", fill: t.paper, stroke: t.ink, "stroke-width": "1.6" };
    switch (type) {
      case "NORMAL":
        return [circle(6, { class: "git-dot", fill: t.ink })];
      case "MERGE":
        return [circle(9, hollow), circle(4.5, { class: "git-dot", fill: t.ink })];
      case "CHERRY_PICK":
        return [circle(7, hollow)];
      case "HIGHLIGHT":
        return [circle(8, { class: "git-focal", fill: t.accent })];
      case "REVERSE":
        return [
          circle(8, hollow),
          h.path.attrs({ class: "git-cross", d: `M ${num(x - 3)} ${num(y - 3)} l 6 6 m 0 -6 l -6 6`, stroke: t.ink, "stroke-width": "1.6", fill: "none" }),
        ];
      case "TAG":
        return [h.rect.attrs({ class: "git-tag", x: num(x - 12), y: num(y - 7), width: "24", height: "14", rx: "4", fill: t.paper, stroke: t.muted })];
    }
  };
  const write = (h: H, cls: string, x: number, y: number, text: string, look: Readonly<Record<string, string>>) =>
    h.svgText.attrs({ class: cls, x: num(x), y: num(y), ...look }).children(text);
  const mono = (size: number) => ({ "font-size": String(size), "font-family": theme.fonts.mono });

  const commit = (h: H, c: PlacedCommit) =>
    h.g.attrs({ "data-commit-id": c.id }).children(
      ...mark(h, c.type, c.at),
      ...c.lines.flatMap(({ kind, text, box }) => {
        const middle = { "text-anchor": "middle" };
        if (kind === "name") return [write(h, "git-ink", c.at.x, box.y + 12, text, { fill: t.ink, "font-size": String(NAME.size), "font-weight": "600", "font-family": theme.fonts.sans, ...middle })];
        if (kind === "sub") return [write(h, "git-muted", c.at.x, box.y + 10, text, { fill: t.muted, ...mono(SUB.size), ...middle })];
        return [
          h.rect.attrs({ class: "git-tag", x: num(box.x), y: num(box.y), width: num(box.width), height: num(box.height), rx: "4", fill: t.paper, stroke: t.muted }),
          write(h, "git-ink", c.at.x, box.y + 12.5, text, { fill: t.ink, ...mono(TAG.size), ...middle }),
        ];
      }),
    );

  return (h: H) =>
    h.svg
      .attrs({
        xmlns: "http://www.w3.org/2000/svg",
        viewBox: `0 0 ${layout.width} ${layout.height}`,
        width: String(layout.width),
        height: String(layout.height),
        role: "img",
        "aria-label": title,
        "data-arc-diagram": "git",
        "data-arc-theme": theme.name,
        "data-arc-mode": adaptiveDarkTheme !== undefined ? "auto" : theme.mode,
      })
      .children(
        ...(dots ? [h.defs(renderDotPatternDef(h, theme))] : []),
        h.rect.attrs({ class: "git-paper", width: String(layout.width), height: String(layout.height), fill: t.paper }),
        ...(dots ? [renderDotOverlay(h, layout.width, layout.height)] : []),
        ...layout.branches.map((b) =>
          h.line.attrs({ class: "git-guide", x1: num(layout.guides.from), y1: num(b.y), x2: num(layout.guides.to), y2: num(b.y), stroke: t.ruleSolid, "stroke-dasharray": "2,4" }),
        ),
        ...layout.links.map((l, i) =>
          h.path.attrs({ class: "git-line", "data-link-index": String(i), d: rounded(l.points), fill: "none", stroke: t.muted, "stroke-width": "1.8", ...(l.kind === "pick" ? { "stroke-dasharray": PICKED } : {}) }),
        ),
        ...layout.branches.map((b) =>
          h.g.attrs({ "data-branch": b.name }).children(
            h.rect.attrs({ class: "git-branch", x: num(b.box.x), y: num(b.box.y), width: num(b.box.width), height: num(b.box.height), rx: "6", fill: t.backendFill, stroke: t.muted }),
            write(h, "git-ink", b.box.x + b.box.width / 2, b.y + 4, decodeEntities(b.name), { fill: t.ink, ...mono(BRANCH.size), "text-anchor": "middle" }),
          ),
        ),
        ...layout.commits.map((c) => commit(h, c)),
        ...(layout.legend === undefined
          ? []
          : [
              h.g.attrs({ "data-legend": "true" }).children(
                h.line.attrs({ class: "git-legend-rule", x1: num(MARGIN), y1: num(layout.legend.y), x2: num(layout.width - MARGIN), y2: num(layout.legend.y), stroke: rgba(t.inkRgb, 0.1) }),
                write(h, "git-muted", MARGIN, layout.legend.y + 16, "LEGEND", { fill: t.muted, ...mono(8), "letter-spacing": "0.18em" }),
                ...layout.legend.items.flatMap((item) => [
                  ...mark(h, item.mark, { x: item.at.x + 14, y: item.at.y }),
                  write(h, "git-muted", item.at.x + 36, item.at.y + 3, item.label, { fill: t.muted, "font-size": "9", "font-family": theme.fonts.sans }),
                ]),
              ),
            ]),
      );
};

const darkCss = ({ tokens: t }: ResolvedTheme): string => `@media (prefers-color-scheme: dark) {
  .git-paper { fill: ${t.paper}; }
  .arc-dot { fill: ${rgba(t.inkRgb, 0.1)}; }
  .git-guide { stroke: ${t.ruleSolid}; }
  .git-line { stroke: ${t.muted}; }
  .git-dot, .git-ink { fill: ${t.ink}; }
  .git-muted { fill: ${t.muted}; }
  .git-hollow { fill: ${t.paper}; stroke: ${t.ink}; }
  .git-cross { stroke: ${t.ink}; }
  .git-focal { fill: ${t.accent}; }
  .git-tag { fill: ${t.paper}; stroke: ${t.muted}; }
  .git-branch { fill: ${t.backendFill}; stroke: ${t.muted}; }
  .git-legend-rule { stroke: ${rgba(t.inkRgb, 0.1)}; }
}`;

// ---------------------------------------------------------------- the other outputs

const partsOf = (layout: GitLayout): DiagramParts => ({
  layout: "graph",
  nodes: [
    ...layout.branches.map((b) => ({ id: `branch:${b.name}`, label: decodeEntities(b.name), kind: "node" as const, box: b.box, radius: 6, selector: selectorOf(b.name, "data-branch") })),
    ...layout.commits.map((c) => ({
      id: c.id,
      label: c.lines.filter((l) => l.kind === "name").map((l) => l.text).join(" "),
      kind: "node" as const,
      box: c.box,
      radius: MARK,
      selector: selectorOf(c.id, "data-commit-id"),
    })),
  ],
  edges: layout.links.map((l, index) => {
    const [x, y] = [l.points.map((p) => p.x), l.points.map((p) => p.y)];
    const box = { x: Math.min(...x), y: Math.min(...y), width: Math.max(...x) - Math.min(...x), height: Math.max(...y) - Math.min(...y) };
    return { index, from: l.from, to: l.to, box, selector: selectorOf(index, "data-link-index") };
  }),
});

const drawio = (layout: GitLayout, title: string, theme: ResolvedTheme): string => {
  const t = theme.tokens;
  const ids = new Map(layout.commits.map((c, i) => [c.id, `c-${i}`]));
  const cell = (id: string, value: string, style: string, b: Rect) =>
    `<mxCell id="${id}" value="${escapeXml(escapeXml(value))}" style="html=1;${style}" vertex="1" parent="1"><mxGeometry x="${num(b.x)}" y="${num(b.y)}" width="${num(b.width)}" height="${num(b.height)}" as="geometry"/></mxCell>`;
  const written = (font: string, size: number, color: string) => `fontFamily=${font};fontSize=${size};fontColor=${solidOver(color, t.paper)};`;
  const look: Readonly<Record<CommitType, readonly [r: number, style: string]>> = {
    NORMAL: [6, `ellipse;fillColor=${t.ink};strokeColor=${t.ink};`],
    MERGE: [9, `shape=doubleEllipse;perimeter=ellipsePerimeter;margin=3;fillColor=${t.paper};strokeColor=${t.ink};strokeWidth=1.6;`],
    CHERRY_PICK: [7, `ellipse;fillColor=${t.paper};strokeColor=${t.ink};strokeWidth=1.6;`],
    REVERSE: [8, `shape=sumEllipse;perimeter=ellipsePerimeter;fillColor=${t.paper};strokeColor=${t.ink};strokeWidth=1.6;`],
    HIGHLIGHT: [8, `ellipse;fillColor=${t.accent};strokeColor=${t.accent};`],
  };
  return mxFile({
    title,
    id: "arc-git-1",
    width: layout.width,
    height: layout.height,
    background: t.paper,
    cells: [
      ...layout.links.map(
        (l, i) =>
          `<mxCell id="l-${i}" style="edgeStyle=none;rounded=1;arcSize=${CORNER * 2};endArrow=none;strokeWidth=1.8;strokeColor=${t.muted};${l.kind === "pick" ? `dashed=1;dashPattern=${PICKED.replace(",", " ")};` : ""}" edge="1" parent="1" source="${ids.get(l.from)}" target="${ids.get(l.to)}">` +
          `<mxGeometry relative="1" as="geometry"><Array as="points">${l.points.slice(1, -1).map((p) => mxPoint(p)).join("")}</Array></mxGeometry></mxCell>`,
      ),
      ...layout.branches.map((b, i) => cell(`b-${i}`, decodeEntities(b.name), `rounded=1;absoluteArcSize=1;arcSize=12;fillColor=${solidOver(t.backendFill, t.paper)};strokeColor=${t.muted};${written(MONO, BRANCH.size, t.ink)}`, b.box)),
      ...layout.commits.flatMap((c, i) => {
        const [r, style] = look[c.type];
        return [
          cell(`c-${i}`, "", style, { x: c.at.x - r, y: c.at.y - r, width: 2 * r, height: 2 * r }),
          ...c.lines.map((l, k) =>
            cell(
              `c-${i}-${k}`,
              l.text,
              l.kind === "tag"
                ? `rounded=1;absoluteArcSize=1;arcSize=8;fillColor=${t.paper};strokeColor=${t.muted};${written(MONO, TAG.size, t.ink)}`
                : `text;align=center;verticalAlign=middle;spacing=0;${l.kind === "name" ? `fontStyle=1;${written(SANS, NAME.size, t.ink)}` : written(MONO, SUB.size, t.muted)}`,
              l.box,
            ),
          ),
        ];
      }),
    ],
  });
};

const GLYPHS: Readonly<Record<CommitType, Glyph>> = { NORMAL: ["●", "*"], MERGE: ["◉", "@"], CHERRY_PICK: ["○", "o"], REVERSE: ["⊗", "x"], HIGHLIGHT: ["◆", "#"] };

export const gitTextScene = (layout: GitLayout, theme: ResolvedTheme): TextScene => {
  const t = theme.tokens;
  const scene = new TextScene({ cellWidth: 9, cellHeight: 20, maxGap: { columns: 6, rows: 2 } });
  for (const l of layout.links) scene.line(l.points, { stroke: l.kind === "pick" ? "dashed" : "light", round: true, over: true, joinEnds: true, paint: { fg: t.muted } });
  for (const b of layout.branches) scene.textAt(b.box.x, b.y, decodeEntities(b.name), { fg: t.ink, bold: true }, { width: b.box.width });
  for (const c of layout.commits) {
    for (const l of c.lines) scene.label(l.box, l.kind === "tag" ? `[${l.text}]` : l.text, l.kind === "sub" ? { fg: t.muted } : { fg: t.ink });
    scene.mark(c.at, GLYPHS[c.type], { fg: c.type === "HIGHLIGHT" ? t.accent : t.ink });
  }
  return scene;
};

// ---------------------------------------------------------------- the extension

export default ((arc) => {
  arc.registerDiagram({
    name: "git",
    types: ["gitGraph"],
    draw: (req) => {
      const model = req.prepared.model as GitModel;
      const leave = (reason: string) => Effect.fail(new CuratedRenderUnsupportedError({ diagramType: "gitGraph", reason }));
      if (model.commits.length === 0) return leave("it has no commits");
      if (model.direction !== "LR" && req.forced !== true) return leave(`only git graphs that go from left to right are drawn, not ${model.direction}`);

      const { title: asked, eyebrow, annotations, theme } = { ...req, annotations: req.prepared.annotations };
      const title = asked ?? annotations.title ?? (model.accTitle || "Git graph");
      const config = (req.prepared.prepared.config as { readonly gitGraph?: Omit<GitOptions, "showLegend"> }).gitGraph;
      const layout = layoutGitGraph(model, { ...config, showLegend: req.showLegend });
      const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
      return Effect.succeed<Drawing>({
        title,
        eyebrow: eyebrow ?? annotations.eyebrow ?? "Git graph · Arc Diagram",
        description: `Git graph of ${count(model.commits.length, "commit", "commits")} on ${count(model.branches.length, "branch", "branches")}.`,
        width: layout.width,
        height: layout.height,
        view: { componentName: "ArcGitSvg", render: view(layout, title, req), darkCss },
        parts: partsOf(layout),
        drawio: drawio(layout, title, theme),
        text: () => gitTextScene(layout, theme),
      });
    },
  });
}) satisfies Extension;
