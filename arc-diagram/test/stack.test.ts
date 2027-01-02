/**
 * The exploded stack: a flowchart with `%% @arc view: exploded`. The property tests sample inputs
 * and prove nothing. Set FC_SEED and FC_RUNS to try others, as in `flowchart-properties.test.ts`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import { contrastRatio } from "../src/contrast.ts";
import { normalizeFlowchartModel } from "../src/diagrams/flowchart/normalize.ts";
import { buildStackMxFile } from "../src/diagrams/stack/drawio.ts";
import { layoutStack, NAME, PLATE, solidBox, SUB, TAG, wrapRows, type StackLayout } from "../src/diagrams/stack/layout.ts";
import { readSize, stackOf, type StackModel } from "../src/diagrams/stack/model.ts";
import { MOTIF_NAMES, motifNames, motifSaidBy, piecesOf } from "../src/diagrams/stack/motifs.ts";
import { stackTextScene } from "../src/diagrams/stack/text.ts";
import { solidPaint } from "../src/diagrams/stack/view.ts";
import { estimateTextWidth } from "../src/diagrams/shared/text.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { renderDiagram } from "../src/pipeline.ts";
import { ACTOR_ROLES, resolveTheme, THEMES } from "../src/themes.ts";
import { drawioCells } from "./drawio-cells.ts";
import { textProblems } from "./text-checks.ts";

const params = { numRuns: Number(process.env["FC_RUNS"] ?? 500), seed: Number(process.env["FC_SEED"] ?? 20261228), includeErrorInReport: true };

const read = async (source: string): Promise<StackModel | string> => {
  const { model, annotations } = await Effect.runPromise(prepareMermaid(source));
  const flowchart = await Effect.runPromise(normalizeFlowchartModel(model, annotations, { groupsAsNodes: true }));
  return stackOf(flowchart, model as Parameters<typeof stackOf>[1], annotations);
};
const stack = async (source: string): Promise<StackModel> => {
  const model = await read(source);
  assert.ok(typeof model !== "string", `not a stack: ${String(model)}\n${source}`);
  return model;
};
const render = (body: string) =>
  Effect.runPromise(renderDiagram(body, { theme: "arc", mode: "light", fonts: "system", formats: ["svg", "ascii"] }));

describe("a flowchart read as a stack", () => {
  it("puts the layers in the order Mermaid draws them, whichever way the lines go", async () => {
    const ids = async (source: string) => (await stack(source)).layers.map((l) => l.id).join(" ");
    assert.equal(await ids("flowchart TB\n a --> b --> c"), "a b c");
    assert.equal(await ids("flowchart BT\n a --> b --> c"), "c b a");
    assert.equal(await ids("flowchart BT\n b --> c\n a --> b"), "c b a");
  });

  it("makes a subgraph a layer and its nodes the parts, joined by the subgraph or by a part", async () => {
    const { layers, links } = await stack(`flowchart TB
      %% @arc focal-node: ui, q
      %% @arc node ui tag=one sub="the top" size="1,240 lines"
      subgraph ui [Interface]
        w[Web<br/>+40]
        m
      end
      subgraph logic [Logic]
        q
      end
      ui --> logic
      q --> db[(Data)]
      click ui "https://example.com/pull/3" "Third"`);
    assert.deepEqual(layers.map((l) => [l.label, l.role, l.parts.map((p) => p.label)]), [["Interface", "focal", ["Web +40", "m"]], ["Logic", "backend", ["q"]], ["Data", "store", []]]);
    assert.deepEqual({ ...layers[0], parts: [] }, {
      id: "ui", label: "Interface", sublabel: "the top", tag: "ONE", role: "focal", link: "https://example.com/pull/3", tooltip: "Third",
      size: { text: "1,240 lines", value: 1240 }, parts: [],
    });
    assert.ok(layers[1]!.parts[0]!.focal);
    assert.deepEqual(links, [{ index: 0, from: "ui", to: "logic" }, { index: 1, from: "logic", to: "db" }]);
  });

  it("reads a size, and what a diff adds and removes together", () => {
    const sizes = { "240 lines": 240, "240 lines in 3 files": 240, "+240 -12": 252, "+240/−12": 252, "1,240": 1240, "~2.5 days": 2.5, "-120 lines": 120, "−120": 120, "0": 0, "big": undefined, "- 120": undefined };
    for (const [text, value] of Object.entries(sizes)) assert.equal(readSize(text), value, text);
  });

  it("says why a flowchart is not a stack, and draws the flowchart", async () => {
    const reasons: ReadonlyArray<readonly [string, RegExp]> = [
      ["flowchart LR\n a --> b", /goes up \(BT\) or down \(TB\)/],
      ["flowchart TB\n a", /one layer/],
      ["flowchart TB\n a --> b\n a --> c", /a leads to more than one layer/],
      ["flowchart TB\n a --> c\n b --> c", /more than one line leads to c/],
      ["flowchart TB\n a --> b --> a", /circle/],
      ["flowchart TB\n a --> b\n c --> d --> c", /circle/],
      ["flowchart TB\n a --> b\n c", /under the other/],
      ["flowchart TB\n a -->|calls| b", /has a label/],
      ["flowchart TB\n subgraph s\n a --> b\n end\n b --> c", /two parts of s/],
      ["flowchart TB\n subgraph s\n subgraph t\n a\n end\n end\n a --> c", /subgraph inside/],
      ["flowchart TB\n a --> b\n b --> b", /b leads to itself/],
      ["flowchart TB\n subgraph s\n a\n b\n end\n a --> c\n b --> c", /more than one line joins s and c/],
      ["flowchart TB\n %% @arc compare: s->t\n subgraph s\n a\n end\n subgraph t\n b\n end", /before and after comparison/],
    ];
    for (const [source, reason] of reasons) {
      assert.match(String(await read(source)), reason, source);
      const out = await render(source.replace("\n", "\n %% @arc view: exploded\n"));
      assert.match(out.svg, /data-arc-diagram="flowchart"/, source);
      assert.ok(out.warnings.some((w) => w.startsWith("didn't draw it as an exploded stack") && reason.test(w)), out.warnings.join("\n"));
    }
  });

  it("still says why when the flowchart can't be drawn either, and Mermaid draws it", async () => {
    const layers = "\n subgraph s\n a\n end\n subgraph t\n b\n end\n";
    const reasons: ReadonlyArray<readonly [string, RegExp]> = [
      [`flowchart LR${layers} s --> t`, /goes up \(BT\) or down \(TB\), not LR; as a flowchart, an edge connects to subgraph "s"$/],
      [`flowchart TB${layers} s -->|base| t`, /has a label; as a flowchart, an edge connects/],
      [`flowchart TB${layers} s --> t\n s --> c`, /s leads to more than one layer; as a flowchart, an edge connects/],
      [`flowchart TB${layers} s --> t\n style a fill:#f00`, /the source sets its own styles \(style a\); .*; as a flowchart, an edge connects/],
      // The same reason is said once
      ["flowchart TB\n a --> b\n style a fill:#f00", /^Fell back to mermaid.js: the source sets its own styles \(style a\); pass --engine curated to draw it curated without them$/],
    ];
    for (const [source, reason] of reasons) {
      const out = await render(source.replace("\n", "\n %% @arc view: exploded\n"));
      assert.equal(out.engine, "mermaid-fallback", source);
      assert.match(out.fallbackReason ?? "", /^(didn't draw it as an exploded stack: |the source sets)/, source);
      assert.ok(out.warnings.some((w) => reason.test(w)), out.warnings.join("\n"));
    }
  });

  it("accents the layers named first, a subgraph or not, whichever way the stack goes", async () => {
    const groups = "subgraph s1\n x\n end\n subgraph s2\n y\n end\n subgraph s3\n z\n end";
    const focal = async (source: string) => {
      const { layers, warnings } = await stack(source);
      return [layers.filter((l) => l.role === "focal").map((l) => l.id).sort().join(" "), layers.flatMap((l) => l.parts.filter((p) => p.focal).map((p) => p.id)).join(" "), warnings.join()];
    };
    for (const direction of ["BT", "TB"]) {
      assert.deepEqual(await focal(`flowchart ${direction}\n %% @arc focal-node: s1, s2, s3\n ${groups}\n s1 --> s2 --> s3`), ["s1 s2", "", "only 2 focal nodes are drawn; ignored s3"]);
    }
    assert.deepEqual(await focal(`flowchart BT\n %% @arc focal-node: s2, x, a\n ${groups}\n a --> s1 --> s2 --> s3`), ["s2", "x", "only 2 focal nodes are drawn; ignored a"]);
    assert.deepEqual(await focal(`flowchart BT\n %% @arc node s3 role=focal\n %% @arc focal-node: a\n ${groups}\n a --> s1 --> s2 --> s3`), ["a s3", "", ""]);
  });

  it("warns about what it leaves out", async () => {
    const { warnings, layers } = await stack(`flowchart TB
      %% @arc focal-node: a, s, t
      %% @arc focal-edge: a->b
      %% @arc node b size=large
      a --> b --> s --> t
      subgraph s
        x
      end
      subgraph t
        y
      end`);
    assert.deepEqual(warnings, ["only 2 focal nodes are drawn; ignored t", "an exploded stack has no focal edges; mark a layer with focal-node", `the size of b doesn't start with a number: "large"`]);
    assert.deepEqual(layers.map((l) => l.role), ["focal", "backend", "focal", "backend"]);
    assert.ok((await render("flowchart TB\n %% @arc view: sideways\n a --> b")).warnings.includes(`couldn't read "%% @arc view: sideways"`));
    for (const other of ["stateDiagram-v2\n a --> b", "classDiagram\n A --> B", "sequenceDiagram\n A->>B: hi", "erDiagram\n A ||--o{ B : has", "gantt\n dateFormat YYYY-MM-DD\n Task :t1, 2026-04-01, 3d", "treeView\n  src/\n    app.ts", "json\n{}", "yaml\na: 1"]) {
      const { warnings, engine } = await render(other.replace("\n", "\n %% @arc view: exploded\n"));
      assert.deepEqual(warnings.filter((w) => w.includes("exploded")), ["didn't draw it as an exploded stack: only a flowchart has that view"], engine);
    }
  });

  it("puts the picture of a layer's kind on its plate in place of its parts, and still names them", async () => {
    const source = (kinds: string) => `flowchart TB
      %% @arc view: exploded
      ${kinds}
      %% @arc node files role=focal
      a[main] --> s --> files
      subgraph s [Selectors]
        one[Accounts.cls]
        two[AccountsTest.cls]
      end
      subgraph files [Services]
        three[BillingService.cls]
      end`;
    const model = await stack(source("%% @arc node a kind=Schema\n %% @arc node s kind=selectors\n %% @arc node files kind=services"));
    assert.deepEqual(model.layers.map((l) => l.motif), ["schema", "selectors", "logic"]);
    assert.deepEqual(model.warnings, []);
    const { layers, legend } = layoutStack(model);
    assert.deepEqual(layers.map((l) => l.parts.length), [0, 0, 0]);
    assert.deepEqual(layers[1]!.text.filter((r) => r.kind === "part").map((r) => r.text), ["Accounts.cls, AccountsTest.cls"]);
    assert.deepEqual(legend?.items.map((i) => i.label), ["Focal"]);

    // A layer with no kind is drawn as it was, beside one with a picture
    const mixed = layoutStack(await stack(source("%% @arc node s kind=selectors")));
    assert.deepEqual(mixed.layers.map((l) => [l.layer.motif, l.parts.length]), [[undefined, 0], ["selectors", 0], [undefined, 1]]);
    assert.deepEqual(mixed.legend?.items.map((i) => i.label), ["Focal", "Part"]);

    const { svg } = await render(source("%% @arc node s kind=selectors"));
    assert.equal(svg?.match(/data-motif="selectors"/g)?.length, 1);
    assert.ok(!svg!.includes('data-node-id="one"') && svg!.includes('data-node-id="three"'));
  });

  it("warns about a kind it has no picture for, and about a focal part that a picture hides", async () => {
    const model = await stack(`flowchart TB
      %% @arc view: exploded
      %% @arc focal-node: one
      %% @arc node a kind=constructor
      %% @arc node s kind=data
      a --> s
      subgraph s
        one
      end`);
    assert.deepEqual(model.layers.map((l) => l.motif), [undefined, "data"]);
    assert.deepEqual(model.warnings, [
      `there is no picture for the kind of a, "constructor": use one of ${motifNames.join(", ")}, or none`,
      "one isn't marked focal: the plate of s shows a picture in place of its parts",
    ]);
    assert.equal(layoutStack(model).legend, undefined);
  });

  it("says which layers could have a picture, until each has a kind or says it wants none", async () => {
    const source = (hints: string) => `flowchart BT
      %% @arc view: exploded
      %% @arc node api role=external
      ${hints}
      api[Partner API] --> tables[Schema] --> expiry --> web[Session routes] --> rest[Schema and routes]
      subgraph expiry [Expiry rules]
        expiry.ts
      end`;
    const hint = async (hints: string) => (await stack(source(hints))).warnings;
    assert.deepEqual(await hint(""), ["a layer can show a picture of its kind, and its label still names its parts: set kind=entry on web, kind=logic on expiry, kind=schema on tables, or kind=none to leave a layer as it is"]);
    assert.deepEqual(await hint("%% @arc node web kind=api\n %% @arc node expiry kind=none"), ["a layer can show a picture of its kind, and its label still names its parts: set kind=schema on tables, or kind=none to leave a layer as it is"]);
    const plain = await stack(source("%% @arc node web kind=none\n %% @arc node expiry kind=none\n %% @arc node tables kind=None"));
    assert.deepEqual([plain.warnings, plain.layers.map((l) => l.motif)], [[], [undefined, undefined, undefined, undefined, undefined]]);
  });

  it("knows the layers that arc-stacked-prs names, and not a name that only looks like one", () => {
    const named = {
      "Prep refactors": "prep", "Schema and config": "schema", "Data access": "data", "Business logic": "logic", "Entry points": "entry", UI: "ui", Cleanup: "cleanup",
      Metadata: "schema", Selectors: "selectors", Domain: "domain", "Unit of Work and Services": "logic", "LWC / Flow / UI": "ui",
    };
    for (const [label, kind] of Object.entries(named)) assert.equal(motifSaidBy(label), kind, label);
    for (const label of ["main", "Billing", "Data science", "Build", "Capital", "Cruise", "Domain rules"]) assert.equal(motifSaidBy(label), undefined, label);
  });
});

// ---------------------------------------------------------------- properties

const word = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom("schema", "sessions.ts", "POST /v1/items", "retry", "ok") },
  { weight: 1, arbitrary: fc.integer({ min: 12, max: 90 }).map((n) => "x".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 20 }).map((n) => "認証".repeat(n)) },
);
const text = (max: number) => fc.array(word, { minLength: 1, maxLength: max }).map((ws) => ws.join(" "));
const layer = fc.record({
  label: text(9),
  parts: fc.option(fc.array(text(2), { minLength: 1, maxLength: 12 }), { nil: undefined }),
  tag: fc.option(text(3), { nil: undefined }),
  sub: fc.option(text(14), { nil: undefined }),
  size: fc.option(fc.nat(5000), { nil: undefined }),
  role: fc.constantFrom("backend", "focal", "store", "external", "input", "optional", "security"),
  kind: fc.option(fc.constantFrom(...motifNames), { nil: undefined }),
});
const source = fc
  .record({ layers: fc.array(layer, { minLength: 2, maxLength: 8 }), up: fc.boolean() })
  .filter(({ layers }) => layers.reduce((n, l) => n + (l.parts?.length ?? 1), 0) <= 40)
  .map(({ layers, up }) =>
    [
      `flowchart ${up ? "BT" : "TB"}`,
      "%% @arc view: exploded",
      ...layers.flatMap((l, i) => [
        `%% @arc node L${i} role=${l.role}${l.tag !== undefined ? ` tag="${l.tag}"` : ""}${l.sub !== undefined ? ` sub="${l.sub}"` : ""}${l.size !== undefined ? ` size="${l.size} lines"` : ""}${l.kind !== undefined ? ` kind=${l.kind}` : ""}`,
        ...(l.parts === undefined ? [`L${i}["${l.label}"]`] : [`subgraph L${i} ["${l.label}"]`, ...l.parts.map((p, k) => `P${i}x${k}["${p}"]`), "end"]),
      ]),
      layers.map((_, i) => `L${i}`).join(" --> "),
    ].join("\n"),
  );
const holds = (check: (model: StackModel, layout: StackLayout) => void | Promise<void>) =>
  fc.assert(
    fc.asyncProperty(source, async (s) => {
      const model = await stack(s);
      await check(model, layoutStack(model));
    }),
    params,
  );

describe("the layout of a stack", () => {
  it("draws nothing off the canvas", () =>
    holds((_, { width, height, layers, legend }) => {
      const boxes = [
        ...layers.flatMap((l) => [solidBox(l.solid), ...l.parts.map((p) => solidBox(p.solid)), ...l.text.map((r) => r.box)]),
        ...(legend?.items.map((i) => ({ x: i.x, y: i.y - 10, width: 44 + estimateTextWidth(i.label, 10.5, 0.62), height: 20 })) ?? []),
      ];
      for (const b of boxes) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height, `${JSON.stringify(b)} in ${width} by ${height}`);
    }));

  it("keeps the text of the layers apart, and off the plates", () =>
    holds((_, { layers }) => {
      layers.forEach((l, i) => {
        for (const r of l.text) assert.ok(r.box.x > solidBox(l.solid).x + solidBox(l.solid).width);
        const under = layers[i + 1]?.text[0];
        if (under !== undefined) assert.ok(under.box.y >= l.text.at(-1)!.box.y + l.text.at(-1)!.box.height + 12);
      });
    }));

  it("keeps every part on its plate, clear of its neighbours and of the plate above", () =>
    holds((_, { layers }) => {
      /** How far apart two places are along the plate's sides, as shares of a side. */
      const across = (dx: number, dy: number) => ({ u: dx / PLATE.half / 2 + dy / PLATE.half, v: dy / PLATE.half - dx / PLATE.half / 2 });
      layers.forEach(({ solid, parts }, i) => {
        const base = parts.map((p) => across(p.solid.center.x - solid.center.x, p.solid.center.y + p.solid.height - solid.center.y));
        base.forEach((at, k) => {
          const side = parts[k]!.solid.half / PLATE.half;
          assert.ok(Math.max(Math.abs(at.u), Math.abs(at.v)) + side / 2 < 0.45, "off the plate");
          for (const other of base.slice(k + 1)) assert.ok(Math.max(Math.abs(at.u - other.u), Math.abs(at.v - other.v)) > side, "one in the other");
          const above = layers[i - 1]?.solid;
          if (above === undefined) return;
          const far = across(0, above.center.y + above.height - solid.center.y);
          assert.ok(Math.max(at.u, at.v) - side / 2 > far.u + 0.5 - 0.02, "behind the plate above");
        });
      });
    }));

  it("keeps every piece of a picture on its plate, and clear of the plate above", async () => {
    for (const name of MOTIF_NAMES) {
      const { layers } = layoutStack(await stack(`flowchart TB\n %% @arc view: exploded\n %% @arc node b kind=${name}\n a --> b`));
      const [above, { solid }] = [layers[0]!, layers[1]!];
      const round = Array.from({ length: 16 }, (_, k) => [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)] as const);
      for (const p of piecesOf(name)) {
        const top = p.is === "line" ? (p.z ?? 0) : (p.z ?? 0) + p.height;
        const points =
          p.is === "line" ? p.through
          : p.is === "drum" ? round.map(([c, s]) => [p.at[0] + c * p.radius, p.at[1] + s * p.radius] as const)
          : [p.from, p.to, [p.from[0], p.to[1]] as const, [p.to[0], p.from[1]] as const];
        if (p.is === "slab") assert.ok(p.from[0] < p.to[0] && p.from[1] < p.to[1], `${name}: a slab goes from its far corner to its near one`);
        for (const [u, v] of points) {
          assert.ok(Math.min(u, v) >= 14 && Math.max(u, v) <= 86, `${name}: ${u}, ${v} is at the plate's edge`);
          const [x, y] = [solid.center.x + ((u - v) * solid.half) / 100, solid.center.y + ((u + v - 100) * solid.half) / 200 - top];
          // Under the plate above when it is inside the foot of that plate
          const inside = Math.abs(x - above.solid.center.x) / above.solid.half + Math.abs(y - above.solid.center.y - above.solid.height) / (above.solid.half / 2);
          assert.ok(inside > 1, `${name}: ${u}, ${v} at ${top} is under the plate above`);
        }
      }
    }
  });

  it("makes a plate thicker the larger its size", () =>
    holds((_, { layers }) => {
      const sized = layers.filter((l) => l.layer.size !== undefined).sort((a, b) => a.layer.size!.value - b.layer.size!.value);
      sized.slice(1).forEach((l, i) => assert.ok(l.solid.height >= sized[i]!.solid.height));
    }));

  it("still tells the others apart when one layer is far larger", async () => {
    const sizes = ["12 lines", "95 lines", "760 lines", "+2,400 -2,380"];
    const model = await stack(`flowchart TB\n %% @arc view: exploded\n${sizes.map((s, i) => ` %% @arc node L${i} size="${s}"`).join("\n")}\n L0 --> L1 --> L2 --> L3`);
    assert.deepEqual(layoutStack(model).layers.map((l) => l.solid.height), [5, 6, 16, 40]);
  });

  it("breaks a word that is longer than a row, at the best place it has", () => {
    assert.deepEqual(wrapRows("packages/app/src/features/session/components/SessionExpiryBanner.test.tsx", 44), ["packages/app/src/features/session/", "components/SessionExpiryBanner.test.tsx"]);
    assert.deepEqual(wrapRows("see ThisIsOneLongIdentifierWithNoSpacesInItAtAll here", 30), ["see ThisIsOneLongIdentifier", "WithNoSpacesInItAtAll here"]);
    assert.deepEqual(wrapRows("9f86d081884c7d659a2feaa0c55ad015a3bf", 30), ["9f86d081884c7d659a2feaa0c55ad0", "15a3bf"]);
    assert.deepEqual(wrapRows("認証".repeat(12), 30), ["認証認証認証認証認証認証認証認", "証認証認証認証認証"]);
    assert.deepEqual(wrapRows("a.ts, sessions.test.ts", 44), ["a.ts, sessions.test.ts"]);
  });

  it("keeps every row of text to the room of a row, and loses none of it", () =>
    holds((_, { layers }) => {
      const room = { tag: TAG.chars, name: NAME.chars, sub: SUB.chars, part: SUB.chars };
      const joined = (text: string) => text.replace(/\s+/g, "");
      for (const { layer, text } of layers) {
        for (const r of text) assert.deepEqual(wrapRows(r.text, room[r.kind]), [r.text]);
        const said = (kind: keyof typeof room) => text.filter((r) => r.kind === kind).map((r) => joined(r.text)).join("");
        assert.equal(said("tag"), joined(layer.tag ?? ""));
        assert.equal(said("name"), joined(layer.label));
        assert.equal(said("sub"), joined([layer.sublabel, layer.size?.text].filter((t) => t !== undefined && t !== "").join("·")));
        assert.equal(said("part"), joined(layer.parts.map((p) => p.label).join(",")));
      }
    }));

  it("says everything in characters", async () => {
    const theme = await Effect.runPromise(resolveTheme("arc", "dark", "system"));
    await holds((model, layout) => {
      const words = layout.layers.flatMap((l) => l.text.map((r) => r.text));
      assert.deepEqual(textProblems(stackTextScene(model, layout, theme), words), []);
    });
  });

  it("exports each plate and part to draw.io, in place", async () => {
    const theme = await Effect.runPromise(resolveTheme("arc", "light", "system"));
    await holds((model, layout) => {
      const cells = drawioCells(buildStackMxFile(model, layout, theme));
      layout.layers.forEach((l, i) => {
        for (const [id, solid] of [[`layer-${i}`, l.solid] as const, ...l.parts.map((p, k) => [`part-${i}-${k}`, p.solid] as const)]) {
          const cell = cells.get(id);
          assert.ok(cell !== undefined && cell.style.includes("isoCube2"), id);
          assert.ok(Math.abs(cell.x - solidBox(solid).x) < 0.01 && Math.abs(cell.y - solidBox(solid).y) < 0.01, id);
        }
        // A picture is an image that covers the top of its plate
        const picture = cells.get(`picture-${i}`);
        assert.equal(picture !== undefined, l.layer.motif !== undefined, `picture-${i}`);
        if (picture === undefined) return;
        assert.ok(Math.abs(picture.x - (l.solid.center.x - PLATE.half)) < 0.01 && Math.abs(picture.y - (l.solid.center.y - PLATE.depth)) < 0.01, `picture-${i}`);
        const image = /image=data:image\/svg\+xml,([A-Za-z0-9+/=]+);/.exec(picture.style)?.[1];
        assert.ok(image !== undefined && /^<svg [^>]*viewBox="[-\d. ]+">(<path [^>]*\/>)+<\/svg>$/.test(atob(image)), `picture-${i}`);
      });
    });
  });
});

it("outlines every plate at 3:1 on the paper and every part at 3:1 on its plate, in each built-in theme", async () => {
  for (const name of Object.keys(THEMES)) {
    for (const mode of ["light", "dark"] as const) {
      const theme = await Effect.runPromise(resolveTheme(name, mode, "system"));
      for (const role of ACTOR_ROLES) {
        const plate = solidPaint(theme, role);
        const parts = role === "focal" ? (["part-tinted", "part-focal"] as const) : (["part", "part-strong", "part-focal"] as const);
        const pairs = [[role, plate.stroke, theme.tokens.paper] as const, ...parts.map((look) => [`${look} on ${role}`, solidPaint(theme, look).stroke, plate.top] as const)];
        for (const [what, line, under] of pairs) {
          const ratio = contrastRatio(line, under);
          assert.ok(ratio >= 3, `${name} ${mode} ${what}: ${ratio.toFixed(2)}`);
        }
      }
    }
  }
});
