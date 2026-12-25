/**
 * The git graph extension on histories that fast-check makes up, through Mermaid's real parser:
 * nothing is off the canvas or over anything else, and no line can be taken for another.
 *
 * These sample inputs; they prove nothing. FC_SEED and FC_RUNS work as in flowchart-properties.test.ts.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import gitGraph, { gitTextScene, layoutGitGraph, type GitLayout, type GitModel } from "../extensions/git-graph.ts";
import { BUILT_IN, extend } from "../src/diagrams/registry.ts";
import { recorder } from "../src/extension.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { renderDiagram, type RenderDiagramOptions } from "../src/pipeline.ts";
import { resolveTheme } from "../src/themes.ts";
import { decodeXml, drawioCells } from "./drawio-cells.ts";
import { sharedStretch } from "./flow-geometry.ts";
import { textProblems } from "./text-checks.ts";

const params = { numRuns: Number(process.env["FC_RUNS"] ?? 1000), seed: Number(process.env["FC_SEED"] ?? 20261225), includeErrorInReport: true };
const THEME = await Effect.runPromise(resolveTheme("arc", "light"));

const { api, contribution } = recorder();
await gitGraph(api);
const registry = extend(BUILT_IN, [contribution]);
const draw = (source: string, options: RenderDiagramOptions = {}) => Effect.runPromise(renderDiagram(source, { registry, theme: "arc", mode: "light", fonts: "system", formats: ["svg"], ...options }));
const model = async (source: string) => (await Effect.runPromise(prepareMermaid(source))).model as GitModel;

const RELEASE = `gitGraph
  commit id: "Start"
  commit id: "Editor" tag: "v1.0"
  branch develop
  commit id: "Sync queue"
  branch feature/print
  commit id: "Page layout"
  commit id: "Wristbands" type: HIGHLIGHT
  checkout develop
  commit
  merge feature/print id: "Merge print" tag: "rc.1"
  checkout main
  branch hotfix
  commit id: "Fix login" msg: "a & b"
  checkout main
  merge hotfix tag: "v1.0.1"
  checkout develop
  cherry-pick id: "Fix login"
  commit id: "Bad idea" type: REVERSE
  checkout main
  merge develop tag: "v2.0"`;

// ---------------------------------------------------------------- generator

const word = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom("Fix login", "Start", "v2", "Undo & redo <b>", "a much longer name than most commits have") },
  { weight: 1, arbitrary: fc.integer({ min: 12, max: 40 }).map((n) => "x".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 14 }).map((n) => "認証".repeat(n)) },
);
const step = fc.record({
  op: fc.constantFrom("commit", "commit", "commit", "branch", "checkout", "checkout", "merge", "merge", "pick", "pick", "pick"),
  pick: fc.nat(1000),
  name: fc.option(word),
  msg: fc.option(word),
  tag: fc.option(word),
  type: fc.constantFrom("", "", "", " type: HIGHLIGHT", " type: REVERSE"),
  order: fc.option(fc.integer({ min: 0, max: 5 })),
});

/** Turns steps into source that Mermaid takes, by leaving out those git would refuse. */
const historyOf = (steps: ReadonlyArray<typeof step extends fc.Arbitrary<infer S> ? S : never>): string => {
  const lines = ['  commit id: "c0"'];
  const seen = new Map<string, ReadonlySet<string>>([["c0", new Set(["c0"])]]); // each commit, with those before it
  const merges = new Map<string, string>(); // and the first parent of each merge
  const heads = new Map([["main", "c0"]]);
  const madeOn = new Map([["c0", "main"]]);
  let at = "main";
  steps.forEach((s, i) => {
    const head = heads.get(at)!;
    const add = (id: string, ...parents: ReadonlyArray<string>) => {
      seen.set(id, new Set([id, ...parents.flatMap((p) => [...seen.get(p)!])]));
      heads.set(at, id);
      madeOn.set(id, at);
    };
    const id = `${s.name ?? "c"} ${i}`;
    const tag = s.tag === null ? "" : ` tag: "${s.tag}"`;
    const others = [...heads].filter(([b, h]) => b !== at && !seen.get(head)!.has(h) && madeOn.get(head) !== b);
    if (s.op === "commit") {
      lines.push(`  commit id: "${id}"${s.msg === null ? "" : ` msg: "${s.msg}"`}${tag}${s.type}`);
      add(id, head);
    } else if (s.op === "branch" && heads.size < 6) {
      at = `b${i}${s.pick % 3 === 0 ? "/with-a-longer-name" : ""}`;
      lines.push(`  branch ${at}${s.order === null ? "" : ` order: ${s.order}`}`);
      heads.set(at, head);
    } else if (s.op === "checkout") {
      at = [...heads.keys()][s.pick % heads.size]!;
      lines.push(`  checkout ${at}`);
    } else if (s.op === "merge" && others.length > 0) {
      const [branch, h] = others[s.pick % others.length]!;
      lines.push(`  merge ${branch} id: "${id}"${tag}`);
      merges.set(id, head);
      add(id, head, h);
    } else if (s.op === "pick") {
      const free = [...seen.keys()].filter((c) => !seen.get(head)!.has(c));
      const from = free[s.pick % (free.length || 1)];
      if (from === undefined) return;
      const parent = merges.get(from);
      lines.push(`  cherry-pick id: "${from}"${parent === undefined ? "" : ` parent: "${parent}"`}`);
      // Mermaid makes up its id, so the next one has to name the branch's head
      lines.push(`  commit id: "after ${i}"`);
      add(`after ${i}`, head);
    }
  });
  return `gitGraph\n${lines.join("\n")}`;
};
/** Half of them start with two branches that have parted, or few would get to a merge or a pick. */
const parted = (["branch", "commit", "checkout", "commit"] as const).map((op) => ({ op, pick: 0, name: null, msg: null, tag: null, type: "" as const, order: null }));
const history = fc.tuple(fc.boolean(), fc.array(step, { minLength: 1, maxLength: 30, size: "max" })).map(([part, steps]) => historyOf(part ? [...parted, ...steps] : steps));

// ---------------------------------------------------------------- what a drawing must keep

/** How far a line stays from text and from other commits. */
const CLEAR = 4;

const problemsOf = (m: GitModel, layout: GitLayout): ReadonlyArray<string> => {
  const problems: Array<string> = [];
  const { width, height, commits, links, branches, legend } = layout;
  const boxes = [
    ...commits.flatMap((c) => [{ of: c.id, what: `mark of ${c.id}`, x: c.at.x - 9, y: c.at.y - 9, width: 18, height: 18 }, ...c.lines.map((l) => ({ of: c.id, what: `"${l.text}" of ${c.id}`, ...l.box }))]),
    ...branches.map((b) => ({ of: `branch ${b.name}`, what: `branch ${b.name}`, ...b.box })),
  ];
  for (const b of boxes) if (b.x < 0 || b.y < 0 || b.x + b.width > width || b.y + b.height > (legend?.y ?? height)) problems.push(`off the canvas: ${b.what}`);
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) problems.push(`${a.what} over ${b.what}`);

  const at = new Map(commits.map((c) => [c.id, c.at]));
  const segments = links.flatMap((l, link) => l.points.slice(1).map((q, i) => ({ l, link, p: l.points[i]!, q })));
  for (const { l, p, q } of segments) {
    const name = `line ${l.from} to ${l.to}`;
    if (p.x !== q.x && p.y !== q.y) problems.push(`slanted: ${name}`);
    const [x0, x1, y0, y1] = [Math.min(p.x, q.x), Math.max(p.x, q.x), Math.min(p.y, q.y), Math.max(p.y, q.y)];
    if (x0 < 0 || y0 < 0 || x1 > width || y1 > (legend?.y ?? height)) problems.push(`off the canvas: ${name}`);
    for (const b of boxes) {
      const own = b.what.startsWith("mark of") && (b.of === l.from || b.of === l.to);
      if (!own && x0 < b.x + b.width + CLEAR && x1 > b.x - CLEAR && y0 < b.y + b.height + CLEAR && y1 > b.y - CLEAR) problems.push(`${name} is on ${b.what}`);
    }
  }
  // Lines may run together only where they leave the same commit
  for (const [i, a] of segments.entries())
    for (const b of segments.slice(i + 1)) if (a.link !== b.link && a.l.from !== b.l.from && sharedStretch({ a: a.p, b: a.q }, { a: b.p, b: b.q }) > 0) problems.push(`${a.l.from} to ${a.l.to} and ${b.l.from} to ${b.l.to} run together`);

  for (const l of links) if (l.points[0] !== at.get(l.from) || l.points.at(-1) !== at.get(l.to)) problems.push(`${l.from} to ${l.to} doesn't join them`);
  const wanted = m.commits.flatMap((c) => c.parents.map((p) => `${p} -> ${c.id}`));
  assert.deepEqual(links.map((l) => `${l.from} -> ${l.to}`), wanted);
  return problems;
};

describe("the git graph extension", () => {
  it("keeps everything apart, on made-up histories", async () => {
    await fc.assert(
      fc.asyncProperty(history, async (source) => {
        const m = await model(source);
        assert.deepEqual(problemsOf(m, layoutGitGraph(m)), []);
      }),
      params,
    );
  });

  it("keeps everything apart in characters too", async () => {
    await fc.assert(
      fc.asyncProperty(history, async (source) => {
        const layout = layoutGitGraph(await model(source));
        const texts = [...layout.commits.flatMap((c) => c.lines.map((l) => (l.kind === "tag" ? `[${l.text}]` : l.text))), ...layout.branches.map((b) => b.name)];
        assert.deepEqual(textProblems(gitTextScene(layout, THEME), texts), []);
      }),
      { ...params, numRuns: Math.ceil(params.numRuns / 5) },
    );
  });

  it("draws every output, with each commit and branch in all of them", async () => {
    const out = await draw(RELEASE, { mode: "auto", dots: true, formats: ["svg", "drawio.svg", "html", "png", "ascii", "ansi", "parts.json"] });
    assert.equal(out.engine, "curated-git", out.fallbackReason);
    assert.deepEqual(out.warnings, []);
    const { nodes, edges } = out.parts!;
    assert.equal(nodes.length, 12 + 4);
    assert.equal(edges.length, 11 + 3 + 1); // a line to each commit but the first, three merges and a pick
    assert.equal(new Set(nodes.map((n) => n.id)).size, nodes.length);
    for (const part of [...nodes, ...edges]) {
      const attribute = /^\[(.*)\]$/.exec(part.selector)![1]!;
      assert.equal(out.svg.split(` ${attribute}`).length, 2, `${part.selector} finds one element`);
    }
    // Every class that has a color has one for the dark too
    const [, css, body] = /<style>(.*?)<\/style>(.*)/s.exec(out.svg)!;
    for (const [, name] of body!.matchAll(/class="(git-[a-z-]+)"/g)) assert.ok(css!.includes(`.${name} `) || css!.includes(`.${name},`), `${name} has no dark color`);
    for (const text of ["Merge print", "from Fix login", "a & b", "[v2.0]", "feature/print"]) assert.ok(out.ascii!.includes(text), `"${text}" in characters`);
    assert.ok(!out.ascii!.includes("merged branch"));
    assert.equal(out.png!.length > 10_000, true);
    const cells = drawioCells(decodeXml(/ content="([^"]*)"/.exec(out.drawioSvg!)![1]!));
    const lines = [...cells.values()].filter((c) => c.kind === "edge");
    assert.equal(lines.length, edges.length);
    for (const l of lines) assert.ok(cells.has(l.source!) && cells.has(l.target!));
    const written = [...cells.values()].map((c) => decodeXml(c.html));
    for (const text of ["feature/print", "Merge print", "a & b", "v2.0"]) assert.ok(written.includes(text), `"${text}" in draw.io`);
  });

  it("follows the source's own settings", async () => {
    const plain = await model(RELEASE);
    assert.equal(layoutGitGraph(plain, { showBranches: false }).branches.length, 0);
    assert.ok(layoutGitGraph(plain, { showCommitLabel: false }).commits.every((c) => c.lines.every((l) => l.kind === "tag")));
    assert.equal(layoutGitGraph(plain, { showLegend: false }).legend, undefined);
    const hidden = await draw(`---\nconfig:\n  gitGraph:\n    showBranches: false\n---\n${RELEASE}`);
    assert.equal(hidden.parts!.nodes.length, 12);
    const ordered = await model('gitGraph\n  commit\n  branch last order: 9\n  commit\n  branch first order: 1\n  commit');
    assert.deepEqual(layoutGitGraph(ordered).branches.map((b) => b.name), ["main", "first", "last"]);
  });

  it("names a picked merge, and not Mermaid's note of its parent", async () => {
    const m = await model('gitGraph\n commit\n branch dev\n commit id: "a"\n branch f\n commit\n checkout dev\n commit id: "b"\n merge f id: "M"\n commit\n checkout main\n cherry-pick id: "M" parent: "b"');
    assert.deepEqual(layoutGitGraph(m).commits.at(-1)!.lines.map((l) => l.text), ["from M"]);
  });

  it("leaves to Mermaid what it doesn't draw, unless it is made to", async () => {
    const down = 'gitGraph TB:\n  commit\n  branch a\n  commit';
    const left = await draw(down);
    assert.equal(left.engine, "mermaid-fallback");
    assert.match(left.fallbackReason!, /left to right.*not TB/);
    assert.equal((await draw(down, { engine: "curated" })).engine, "curated-git");
    assert.match((await draw("gitGraph")).fallbackReason!, /no commits/);
  });
});
