#!/usr/bin/env node
/**
 * Tests for scripts/component.ts and scripts/figure.ts. Run: node arc-html-response/tests/test-figure.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createSuite, needPackages, runCmd, SKILL_DIR, typecheck, withTempDir } from "./helpers.ts";

needPackages(SKILL_DIR, "page figure tests");
needPackages(resolve(SKILL_DIR, "..", "arc-design"), "page figure tests");
typecheck(SKILL_DIR);

const suite = createSuite();
const component = join(SKILL_DIR, "scripts", "component.ts");
const figure = join(SKILL_DIR, "scripts", "figure.ts");

withTempDir("arc-figure-", (work) => {
  suite.ok("page tools typecheck");

  const compSteps = runCmd(process.execPath, [component, "steps"]);
  if (compSteps.out.includes("component: steps") && compSteps.out.includes("steps-bar") && !compSteps.out.includes("component: stats")) {
    suite.ok("component.ts prints one block");
  } else {
    suite.no("component.ts prints one block", compSteps.out);
  }

  const compBad = runCmd(process.execPath, [component, "nope"]);
  if (compBad.code !== 0) suite.ok("component.ts rejects an unknown name");
  else suite.no("component.ts rejects an unknown name", "exit 0");

  const compNone = runCmd(process.execPath, [component]);
  if (compNone.code !== 0) suite.ok("component.ts prints usage on no arguments");
  else suite.no("component.ts prints usage on no arguments", "exit 0");

  const template = readFileSync(join(SKILL_DIR, "template.html"), "utf8");
  const page = join(work, "page.html");
  writeFileSync(
    page,
    template.replace(
      /<main>[\s\S]*<\/main>/,
      `<main><h1>Diagram check</h1><div class="dd-wrap" data-diagram="main"><!-- figure:main --></div><p class="note dd-hint">Scroll sideways.</p></main>`,
    ),
  );

  const shots = join(work, "shots");
  const res = runCmd(process.execPath, [figure, page, "--shots", shots]);
  if (res.code === 0 && /^lint:/m.test(res.out) && /^layout:/m.test(res.out) && /^tokens:/m.test(res.out)) {
    suite.ok("figure.ts checks a hand-drawn page");
  } else {
    suite.no("figure.ts checks a hand-drawn page", res.out);
  }
  if (existsSync(join(shots, "sheet.png"))) suite.ok("figure.ts writes one combined screenshot");
  else suite.no("figure.ts writes one combined screenshot", res.out);

  // Workspace path:line citation verification
  const repo = join(work, "repo");
  mkdirSync(join(repo, "src"), { recursive: true });
  writeFileSync(join(repo, "src", "app.ts"), "line 1\nline 2\nline 3\n");

  const refsOk = join(work, "refs-ok.html");
  const refsBad = join(work, "refs-bad.html");
  writeFileSync(refsOk, template.replace(/<main>[\s\S]*<\/main>/, `<main><h1>Refs ok</h1><p>See <code>src/app.ts:1-3</code>.</p></main>`));
  writeFileSync(
    refsBad,
    template
      .replace("</style>", ".at{color:var(--dim)}\n</style>")
      .replace(/<main>[\s\S]*<\/main>/, `<main><h1>Refs bad</h1><p>See <code>src/app.ts:1-9</code> and <span class="at">src/missing.ts:4</span>.</p></main>`),
  );

  const okRes = runCmd(process.execPath, [figure, refsOk, "--root", repo, "--shots", join(work, "shots-ok")]);
  if (okRes.code === 0 && /^refs: ok \(1 verified\)/m.test(okRes.out)) suite.ok("figure.ts verifies valid path:line refs");
  else suite.no("figure.ts verifies valid path:line refs", okRes.out);

  const badRes = runCmd(process.execPath, [figure, refsBad, "--root", repo, "--shots", join(work, "shots-bad")]);
  if (badRes.code === 0 && badRes.out.includes("exceeds file length (3 lines)") && badRes.out.includes("file not found")) {
    suite.ok("figure.ts warns on out-of-range and missing path:line refs");
  } else {
    suite.no("figure.ts warns on out-of-range and missing path:line refs", badRes.out);
  }

  const arcDiagram = resolve(SKILL_DIR, "..", "arc-diagram");
  if (existsSync(join(arcDiagram, "src", "cli.ts")) && existsSync(join(arcDiagram, "node_modules"))) {
    const flow = join(work, "flow.mmd");
    writeFileSync(flow, "flowchart TB\n  A([Browser]) -->|request| B[API]\n  B --> C[(Store)]\n");
    const dRes = runCmd(process.execPath, [figure, page, "--diagram", flow, "--shots", join(work, "shots2")]);
    const updated = readFileSync(page, "utf8");
    if (dRes.code === 0 && updated.includes('data-arc-diagram="flowchart"') && updated.includes('data-diagram="main"')) {
      suite.ok("figure.ts renders and embeds a diagram");
    } else {
      suite.no("figure.ts renders and embeds a diagram", dRes.out);
    }
  } else {
    console.log("SKIP figure.ts diagram embed (arc-diagram packages not installed)");
  }
});

suite.finish();
