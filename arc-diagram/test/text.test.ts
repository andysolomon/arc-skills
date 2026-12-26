/**
 * Diagrams drawn in characters: the grid that picks each line character, the scene that turns a
 * layout in pixels into cells, and the `ascii` and `ansi` formats of the pipeline.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Effect } from "effect";
import { renderDiagram } from "../src/pipeline.ts";
import { TextGrid, displayWidth } from "../src/text/grid.ts";
import { TextScene } from "../src/text/scene.ts";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const example = (name: string): string => readFileSync(join(rootDir, "examples", `${name}.mmd`), "utf8");
const lines = (...rows: ReadonlyArray<string>): string => `${rows.join("\n")}\n`;
/** Text with the colors taken out, as a terminal shows it. */
const plain = (ansi: string): string => ansi.replace(/\u001b\[[0-9;]*m/g, "");

describe("text grid", () => {
  it("joins lines that meet with the character for their directions and weights", () => {
    const grid = new TextGrid();
    for (let c = 0; c <= 6; c += 1) grid.arms(c, 1, c === 0 ? [1] : c === 6 ? [3] : [1, 3], "light", {});
    for (let r = 0; r <= 2; r += 1) grid.arms(3, r, r === 0 ? [2] : r === 2 ? [0] : [0, 2], "heavy", {});
    grid.arms(0, 1, [2], "light", {}, { round: true });
    grid.arms(0, 2, [0], "dashed", {});
    assert.equal(grid.print({ charset: "unicode" }), lines("   ┃", "╭──╂───", "┆  ┃"));
    assert.equal(grid.print({ charset: "ascii" }), lines("   #", ".--+---", ":  #"));
  });

  it("gives a wide character two cells and a combining mark none", () => {
    assert.equal(displayWidth("日本 ok"), 7);
    assert.equal(displayWidth("e\u0301"), 1);
    const grid = new TextGrid();
    assert.equal(grid.write(0, 0, "日本", {}), 4);
    grid.arms(4, 0, [0, 2], "light", {});
    grid.arms(4, 1, [0, 2], "light", {});
    grid.write(0, 1, "abcd", {});
    assert.equal(grid.print({ charset: "unicode" }), lines("日本│", "abcd│"));
  });

  it("keeps text when a line is drawn through it, and reports text written over text", () => {
    const grid = new TextGrid();
    grid.write(0, 0, "name", {});
    grid.arms(1, 0, [0, 2], "light", {});
    assert.equal(grid.print({ charset: "unicode" }), lines("name"));
    assert.deepEqual(grid.conflicts, []);
    grid.write(3, 0, "x", {});
    assert.deepEqual(grid.conflicts, [[0, 3]]);
  });

  it("sends a color only where it changes, on paper, and ends every line with a reset", () => {
    const grid = new TextGrid();
    grid.write(0, 0, "ab", { fg: "#ff0000", bold: true });
    grid.write(3, 0, "c", { fg: "#ff0000" });
    grid.write(4, 0, "d", {});
    const [above, row] = grid.print({ charset: "unicode", color: { paper: "#ffffff", ink: "#000000" } }).split("\n");
    // A row of paper names the background alone.
    assert.equal(above, `\u001b[48;2;255;255;255m${" ".repeat(9)}\u001b[0m`);
    // The space between "ab" and "c" changes nothing; "c" only drops the weight, "d" only changes color.
    assert.equal(row, "\u001b[48;2;255;255;255m  \u001b[1;38;2;255;0;0mab \u001b[22mc\u001b[38;2;0;0;0md  \u001b[0m");
  });
});

describe("text scene", () => {
  const twoBoxes = (): TextScene => {
    const scene = new TextScene({ cellWidth: 10, cellHeight: 22 });
    const a = scene.box({ x: 0, y: 0, width: 120, height: 44 }, { corners: "round", title: { text: "API" }, lines: [{ text: "Gateway" }] });
    const b = scene.box({ x: 400, y: 0, width: 120, height: 44 }, { stroke: "heavy", lines: [{ text: "Store" }, { text: "Postgres" }] });
    const points = [{ x: 120, y: 22 }, { x: 400, y: 22 }];
    scene.line(points, { start: { attach: a }, end: { attach: b, head: "arrow" } });
    scene.label({ x: 230, y: 4, width: 60, height: 12 }, "writes", {}, points);
    return scene;
  };

  it("draws each box around its text and each line up to the boxes it joins", () => {
    assert.equal(
      twoBoxes().render({ charset: "unicode" }),
      lines(
        "                                         ┏━━━━━━━━━━┓",
        "╭─ API ───╮                              ┃  Store   ┃",
        "│ Gateway ├──────────── writes ─────────►┃ Postgres ┃",
        "╰─────────╯                              ┗━━━━━━━━━━┛",
      ),
    );
  });

  it("draws the same scene with +, - and | only, under its title", () => {
    assert.equal(
      twoBoxes().render({ charset: "ascii", title: "Two boxes" }),
      lines(
        "Two boxes",
        "",
        "                                         +==========+",
        ".- API ---.                              #  Store   #",
        "| Gateway +------------ writes ---------># Postgres #",
        "'---------'                              +==========+",
      ),
    );
  });

  it("says where it wrote each text, counted from the top left of the drawing", () => {
    const scene = twoBoxes();
    const rows = scene.render({ charset: "unicode" }).split("\n");
    assert.deepEqual(scene.conflicts, []);
    assert.equal(scene.written.length, 5);
    for (const w of scene.written) assert.equal(rows[w.row]!.slice(w.col, w.col + w.text.length), w.text);
  });

  it("keeps things in the order the layout has them, with no more empty space than asked for", () => {
    const scene = new TextScene({ cellWidth: 10, cellHeight: 22, maxGap: { columns: 4, rows: 2 } });
    const a = scene.box({ x: 0, y: 0, width: 120, height: 44 }, { lines: [{ text: "A" }] });
    const b = scene.box({ x: 400, y: 300, width: 120, height: 44 }, { lines: [{ text: "B" }] });
    scene.line([{ x: 60, y: 44 }, { x: 60, y: 322 }, { x: 400, y: 322 }], {
      stroke: "dashed",
      round: true,
      start: { attach: a },
      end: { attach: b, head: "arrow" },
    });
    assert.equal(
      scene.render({ charset: "unicode" }),
      lines("┌───┐", "│ A │", "└─┬─┘", "  ┆         ┌───┐", "  ╰┄┄┄┄┄┄┄┄►│ B │", "            └───┘"),
    );
  });

  it("keeps a label beside the stretch of its line that the layout has it beside", () => {
    const scene = new TextScene({ cellWidth: 10, cellHeight: 22, maxGap: { columns: 6, rows: 3 } });
    // Far above, and over the label's columns: by itself it would push the label down past its line.
    scene.box({ x: 150, y: 0, width: 200, height: 40 }, { lines: [{ text: "Far above" }] });
    const box = scene.box({ x: 0, y: 400, width: 100, height: 200 }, { fitY: "span", lines: [{ text: "Loop" }] });
    const loop = [{ x: 100, y: 480 }, { x: 140, y: 480 }, { x: 140, y: 520 }, { x: 100, y: 520 }];
    scene.line(loop, { round: true, start: { attach: box }, end: { attach: box, head: "arrow" } });
    scene.label({ x: 160, y: 492, width: 40, height: 16 }, "tick", {}, loop);
    const rows = scene.render({ charset: "unicode" }).split("\n");
    const [out, back] = [rows.findIndex((r) => r.includes("╮")), rows.findIndex((r) => r.includes("◄"))];
    const label = rows.findIndex((r) => r.includes("tick"));
    assert.ok(out < label && label < back, rows.join("\n"));
  });
});

describe("ascii and ansi formats", () => {
  it("draws a curated diagram in characters, plain and in the theme's colors", async () => {
    const out = await Effect.runPromise(renderDiagram(example("oauth-refresh"), { theme: "arc", mode: "dark", formats: ["ascii", "ansi"] }));
    assert.ok(out.ascii !== undefined && out.ansi !== undefined);
    assert.equal(out.png, undefined);
    assert.match(out.ascii, /^Bearer call with token refresh\n\n/);
    assert.doesNotMatch(out.ascii, /\u001b/);
    for (const text of ["Client", "Resource server", "GET /resource + bearer", "ALT [token valid]", "[else · 401]", "POST /token · refresh"]) {
      assert.ok(out.ascii.includes(text), text);
    }
    // The same drawing, on the theme's paper, with a margin around it.
    const { paper } = out.theme.tokens;
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(paper.slice(i, i + 2), 16));
    const colored = out.ansi.trimEnd().split("\n");
    for (const row of colored) {
      assert.ok(row.endsWith("\u001b[0m"), row);
      assert.ok(row.includes(`48;2;${r};${g};${b}m`), row);
    }
    const drawing = out.ascii.trimEnd().split("\n").slice(2);
    assert.deepEqual(colored.slice(3, -1).map((row) => plain(row).slice(2).trimEnd()), drawing);
  });

  it("draws with ASCII characters alone when asked to", async () => {
    const out = await Effect.runPromise(renderDiagram(example("ingest-pipeline"), { formats: ["ascii"], charset: "ascii" }));
    assert.match(out.ascii!, /^[\x20-\x7e\n]+$/);
    assert.ok(out.ascii!.includes("| Dead letters |"));
  });

  it("draws every curated kind of diagram without a warning", async () => {
    for (const name of ["oauth-refresh", "webhook-delivery", "ingest-pipeline", "order-states", "ticket-states", "shop-tables", "payment-classes", "launch-roadmap"]) {
      const out = await Effect.runPromise(renderDiagram(example(name), { formats: ["ascii"] }));
      assert.ok(out.ascii !== undefined && out.ascii.length > 0, name);
      assert.deepEqual(out.warnings, [], name);
    }
  });

  it("leaves a diagram that mermaid.js draws without text, and says so", async () => {
    const out = await Effect.runPromise(renderDiagram("pie title Pets\n  \"Dogs\" : 3\n  \"Cats\" : 2", { formats: ["svg", "ascii", "ansi"] }));
    assert.equal(out.engine, "mermaid-fallback");
    assert.equal(out.ascii, undefined);
    assert.equal(out.ansi, undefined);
    assert.ok(out.warnings.some((w) => /^No ascii or ansi output/.test(w)), out.warnings.join("\n"));
  });

  it("is not written unless asked for", async () => {
    const out = await Effect.runPromise(renderDiagram(example("oauth-refresh"), { formats: ["svg"] }));
    assert.equal(out.ascii, undefined);
    assert.equal(out.ansi, undefined);
  });
});
