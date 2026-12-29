import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BUILT_IN } from "../src/diagrams/registry.ts";
import { THEMES } from "../src/themes.ts";

/** Runs the CLI as a user would, with a home, a project and extensions of its own outside this repo. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = (name: string) => join(root, "test/fixtures/extensions", name);
const PIE = 'pie title Pets\n  "Dogs" : 3\n  "Cats" : 5\n';

let dir = "";
let mine = "";
let project = "";
before(() => void (dir = mkdtempSync(join(tmpdir(), "arc-extensions-"))));
after(() => rmSync(dir, { recursive: true }));
beforeEach((_, done) => {
  const box = mkdtempSync(join(dir, "case-"));
  mine = join(box, "config/arc-diagram/extensions");
  project = join(box, "project");
  mkdirSync(mine, { recursive: true });
  mkdirSync(join(project, ".arc-diagram/extensions"), { recursive: true });
  mkdirSync(join(project, "docs"));
  writeFileSync(join(project, "docs/pets.mmd"), PIE);
  done();
});

const cli = (args: ReadonlyArray<string>, { input, script = join(root, "src/cli.ts") }: { readonly input?: string; readonly script?: string } = {}) => {
  const env = { ...process.env, XDG_CONFIG_HOME: join(mine, "../.."), XDG_STATE_HOME: join(project, "../state") };
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { cwd: dirname(project), env, input, encoding: "utf8" });
  return { status, stdout, stderr, said: stdout + stderr };
};
interface Summary {
  readonly engine: string;
  readonly theme: string;
  readonly fallbackReason: string | null;
  readonly warnings: ReadonlyArray<string>;
  readonly written: ReadonlyArray<{ readonly format: string; readonly path: string }>;
}
const render = (args: ReadonlyArray<string> = [], source?: string): Summary => {
  const chart = source === undefined ? join(project, "docs/pets.mmd") : "-";
  const run = cli(["render", chart, "--json", "--out-dir", join(project, "out"), ...(args.includes("--formats") ? [] : ["--formats", "svg"]), ...args], source === undefined ? {} : { input: source });
  assert.equal(run.status, 0, run.said);
  return JSON.parse(run.stdout) as Summary;
};
const said = (s: Summary) => s.warnings.join("\n");

/** An extension that draws a pie, with one thing wrong in what it returns. */
const brokenPie = (change: string) => `import { Effect } from "effect";
const good = { title: "t", eyebrow: "e", description: "d", width: 10, height: 10, parts: { layout: "graph", nodes: [], edges: [] },
  view: { componentName: "X", darkCss: () => "", render: (h) => h.svg.attrs({ viewBox: "0 0 10 10" }).children() } };
export default (arc) => arc.registerDiagram({ name: "broken", types: ["pie"], draw: () => { ${change} } });`;

describe("extensions", () => {
  it("draw a new type in every format, from outside this repo", () => {
    copyFileSync(fixture("pie.ts"), join(mine, "pie.ts"));
    const out = render(["--formats", "all"]);
    assert.equal(out.engine, "curated-pie");
    assert.deepEqual(out.written.map((w) => w.format), ["svg", "drawio.svg", "html", "png", "ascii", "ansi", "parts.json"]);
    assert.deepEqual(out.warnings, []);
    const read = (ext: string) => readFileSync(join(project, `out/pets.${ext}`), "utf8");
    assert.match(read("svg"), /data-node-id="Dogs"/);
    assert.match(read("svg"), /arc-diagram-mermaid-source/);
    assert.match(read("html"), /data-node-id="Dogs"/);
    assert.match(read("txt"), /│ Dogs 3 │/);
    assert.equal(JSON.parse(read("parts.json")).nodes.length, 2);
    // It has no draw.io page of its own, so that one holds the source
    assert.match(read("drawio.svg"), /<svg[^>]* content="[^"]*Dogs/);
  });

  it("share this arc-diagram and Effect, whatever is installed next to them or however the CLI is reached", () => {
    copyFileSync(fixture("pie.ts"), join(mine, "pie.ts"));
    for (const name of ["effect", "arc-diagram"]) {
      const pkg = join(mine, "node_modules", name);
      mkdirSync(pkg, { recursive: true });
      writeFileSync(join(pkg, "package.json"), JSON.stringify({ name, type: "module", exports: "./index.js" }));
      writeFileSync(join(pkg, "index.js"), 'throw new Error("another copy");');
    }
    const linked = join(dirname(project), "skill");
    symlinkSync(root, linked);
    const run = cli(["render", join(project, "docs/pets.mmd"), "--json", "--out-dir", join(project, "out")], { script: join(linked, "src/cli.ts") });
    assert.equal((JSON.parse(run.stdout) as Summary).engine, "curated-pie", run.stdout);
  });

  it("can be a folder, and other files next to them are left alone", () => {
    mkdirSync(join(mine, "pie"));
    copyFileSync(fixture("pie.ts"), join(mine, "pie/index.ts"));
    mkdirSync(join(mine, "notes"));
    writeFileSync(join(mine, "package.json"), "{}");
    writeFileSync(join(mine, "types.d.ts"), "export {};");
    const out = render();
    assert.equal(out.engine, "curated-pie");
    assert.deepEqual(out.warnings, []);
  });

  it("leave a diagram to Mermaid when they say they can't draw it", () => {
    copyFileSync(fixture("pie.ts"), join(mine, "pie.ts"));
    const out = render([], 'pie\n "a" : 1\n "b" : 1\n "c" : 1\n "d" : 1\n "e" : 1');
    assert.equal(out.engine, "mermaid-fallback");
    assert.equal(out.fallbackReason, "more than four sections");
  });

  it("add a theme, for --theme, for the source and for the contrast check", () => {
    copyFileSync(fixture("midnight.ts"), join(mine, "midnight.ts"));
    const flow = "flowchart LR\n  A --> B";
    assert.equal(render(["--theme", "midnight"], flow).theme, "midnight");
    assert.match(readFileSync(join(project, "out/diagram.svg"), "utf8"), /fill="#0b1026"/);
    assert.equal(render([], `${flow}\n  %% @arc theme: Midnight`).theme, "midnight");
    assert.match(cli(["themes"]).stdout, /^midnight /m);
    const contrast = cli(["check-contrast"]);
    assert.equal(contrast.status, 0, contrast.stdout);
    assert.match(contrast.stdout, /PASS midnight +light +ink /);

    writeFileSync(join(mine, "midnight.ts"), readFileSync(fixture("midnight.ts"), "utf8").replace('muted: "#a3acd0"', 'muted: "#2a3050"'));
    const faint = cli(["check-contrast"]);
    assert.notEqual(faint.status, 0);
    assert.match(faint.stdout, /FAIL midnight +dark +muted /);
  });

  it("say all of a failed run to a reader that is slow to take it", async () => {
    // Themes enough to print more than a pipe or a socket holds
    const midnight = readFileSync(fixture("midnight.ts"), "utf8").replace('muted: "#a3acd0"', 'muted: "#2a3050"');
    writeFileSync(join(mine, "midnights.ts"), midnight.replace("arc.registerTheme({", "for (let n = 0; n < 80; n++) arc.registerTheme({").replace('name: "midnight"', "name: `midnight-${n}`"));
    const run = spawn(process.execPath, [join(root, "src/cli.ts"), "check-contrast"], { cwd: dirname(project), env: { ...process.env, XDG_CONFIG_HOME: join(mine, "../..") }, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    run.stdout.setEncoding("utf8").on("data", (part: string) => void (out += part));
    const closed = once(run, "close");
    // Nothing is read while this thread is stopped
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
    assert.deepEqual(await closed, [1, null]);
    for (let n = 0; n < 80; n++) assert.match(out, new RegExp(`FAIL midnight-${n} +dark +muted `));
    assert.match(out, /contrast check\(s\) failed/);
  });

  it("are missed by name: a theme that isn't there", () => {
    const out = render([], "flowchart LR\n  %% @arc theme: midnight\n  A --> B");
    assert.equal(out.theme, "arc");
    assert.match(said(out), /theme "midnight"/);
    const run = cli(["render", "-", "--theme", "midnight"], { input: PIE });
    assert.notEqual(run.status, 0);
    assert.match(run.said, /no theme "midnight".*arc, chalk/);
  });

  for (const [what, code, why] of [
    ["doesn't parse", "export default (arc) => {", /broken\.ts: /],
    ["needs a package that isn't there", 'import "not-installed"; export default () => {};', /not-installed/],
    ["has no default export", "export const x = 1;", /no default export/],
    ["throws after registering something", 'export default (arc) => { arc.registerDiagram({ name: "x", types: ["pie"], draw: () => 1 }); throw new Error("oops"); };', /oops/],
    ["rejects", 'export default async () => { throw new Error("later"); };', /later/],
    ["names a diagram badly", 'export default (arc) => arc.registerDiagram({ name: "My Pie", types: ["pie"], draw() {} });', /not "My Pie"/],
    ["forgets the types", 'export default (arc) => arc.registerDiagram({ name: "x", draw() {} });', /types: \["gitGraph"\]/],
    ["forgets a color", 'export default (arc) => arc.registerTheme({ name: "x", defaultMode: "dark", light: {}, dark: {} });', /a color for light\.paper/],
  ] as const) {
    it(`are left out whole, with a warning, when one ${what}`, () => {
      writeFileSync(join(mine, "broken.ts"), code);
      copyFileSync(fixture("midnight.ts"), join(mine, "midnight.ts"));
      const out = render(["--theme", "midnight"]);
      assert.equal(out.engine, "mermaid-fallback");
      assert.equal(out.theme, "midnight", "the others still load");
      assert.match(said(out), /Left out/);
      assert.match(said(out), why);
      // Asked for by name, it has to load
      const run = cli(["render", "-", "--no-extensions", "-x", join(mine, "broken.ts")], { input: PIE });
      assert.notEqual(run.status, 0);
      assert.match(run.said, why);
    });
  }

  for (const [what, change] of [
    ["throws", 'throw new Error("oops");'],
    ["fails later", 'return Effect.die("oops");'],
    ["returns a plain object", "return good;"],
    ["has no size", "return Effect.succeed({ ...good, width: NaN });"],
    ["has no parts", "return Effect.succeed({ ...good, parts: undefined });"],
    ["has no view", "return Effect.succeed({ ...good, view: undefined });"],
    ["throws in its view", 'return Effect.succeed({ ...good, view: { ...good.view, render: () => { throw new Error("oops"); } } });'],
    ["draws no svg", "return Effect.succeed({ ...good, view: { ...good.view, render: (h) => h.p() } });"],
    ["throws in its text", 'return Effect.succeed({ ...good, text: () => { throw new Error("oops"); } });'],
  ] as const) {
    it(`hand the diagram to Mermaid when one ${what}`, () => {
      writeFileSync(join(mine, "broken.ts"), brokenPie(change));
      const out = render(["--formats", "svg,png,ascii"]);
      assert.equal(out.engine, "mermaid-fallback");
      assert.match(said(out), /Fell back to mermaid\.js: .*broken/);
      assert.ok(existsSync(join(project, "out/pets.png")));
      // --engine curated is for finding out why
      const run = cli(["render", "-", "--engine", "curated", "--formats", "svg,ascii", "--out-dir", join(project, "out")], { input: PIE });
      assert.notEqual(run.status, 0);
      assert.match(run.said, /broken renderer broke/);
    });
  }

  it("may draw nothing in characters, and say so", () => {
    writeFileSync(join(mine, "plain.ts"), brokenPie("return Effect.succeed(good);"));
    const out = render(["--formats", "svg,ascii"]);
    assert.equal(out.engine, "curated-broken");
    assert.match(said(out), /No ascii output: the broken extension/);
    assert.match(cli(["render", "-", "--formats", "svg,ascii", "--out-dir", join(project, "out")], { input: PIE }).stdout, /\[ascii\] not written: this extension/);
  });

  it("of a project don't run until it is trusted, and stop when it isn't any more", () => {
    const ran = join(project, "ran");
    writeFileSync(join(project, ".arc-diagram/extensions/pie.ts"), `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(ran)}, "");\n${readFileSync(fixture("pie.ts"), "utf8")}`);
    const before = render();
    assert.equal(before.engine, "mermaid-fallback");
    assert.match(said(before), /isn't trusted.*extensions trust/);
    assert.match(cli(["render", join(project, "docs/pets.mmd"), "--out-dir", join(project, "out")]).stderr, /isn't trusted/);
    assert.ok(!existsSync(ran), "it ran without being trusted");

    // Any folder in the project names it, and so does a link to it
    symlinkSync(project, join(dirname(project), "link"));
    assert.equal(cli(["extensions", "trust", join(project, "../link/docs")]).status, 0);
    assert.equal(render().engine, "curated-pie");
    assert.ok(existsSync(ran));
    assert.equal(render(["--no-extensions"]).engine, "mermaid-fallback");

    assert.equal(cli(["extensions", "untrust", project]).status, 0);
    assert.equal(render().engine, "mermaid-fallback");
    assert.notEqual(cli(["extensions", "trust", dirname(project)]).status, 0, "no extensions there");
  });

  it("replace each other in order: built in, yours, the project's, then --extension", () => {
    const named = (name: string) => brokenPie("return Effect.succeed(good);").replace('"broken"', JSON.stringify(name)).replace('"pie"', '"pie", "flowchart-v2"');
    writeFileSync(join(mine, "a.ts"), named("mine"));
    assert.equal(render([], "flowchart LR\n  A --> B").engine, "curated-mine");
    assert.match(cli(["extensions"]).stdout, /flowchart-v2, replacing the built-in one/);

    writeFileSync(join(project, ".arc-diagram/extensions/a.ts"), named("project"));
    cli(["extensions", "trust", project]);
    const theirs = render();
    assert.equal(theirs.engine, "curated-project");
    assert.match(said(theirs), /project.*a\.ts replaces the diagram type pie of .*config.*a\.ts/);

    writeFileSync(join(project, "b.ts"), named("flag"));
    assert.equal(render(["-x", join(project, "b.ts")]).engine, "curated-flag");
    assert.equal(render(["-x", join(project, "b.ts"), "--no-extensions"]).engine, "curated-flag");
  });

  it("bring in the built-in themes unchanged", () => {
    assert.deepEqual(Object.fromEntries(BUILT_IN.themes), THEMES);
  });
});
