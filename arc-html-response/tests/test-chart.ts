#!/usr/bin/env node
/**
 * Puts arc-chart's charts, with worst-case data, into a page made from the template and the whole kit,
 * and holds that page to every page check. Run: node arc-html-response/tests/test-chart.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createSuite, needPackages, runCmd, SKILL_DIR, typecheck, withTempDir } from "./helpers.ts";

const chartDir = resolve(SKILL_DIR, "..", "arc-chart");
const designDir = resolve(SKILL_DIR, "..", "arc-design");
for (const dir of [SKILL_DIR, chartDir, designDir]) needPackages(dir, "page chart tests");
typecheck(SKILL_DIR);

const figure = join(SKILL_DIR, "scripts", "figure.ts");
const applyTheme = join(SKILL_DIR, "scripts", "apply-theme.ts");
const checkLayout = join(SKILL_DIR, "scripts", "check-layout.ts");
const suite = createSuite();

withTempDir("arc-chart-page-", (work) => {
  const long = "Paramètres_de_confidentialité_Benachrichtigungseinstellungen";
  const beforeAfter = join(work, "before-after.mmd");
  const queue = join(work, "queue.mmd");
  const share = join(work, "share.mmd");
  const units = join(work, "units.mmd");

  writeFileSync(
    beforeAfter,
    `xychart\n  %% @arc unit: event|events\n  %% @arc focal: ${long}\n  %% @arc note ${long}: ${long}\n  %% @arc switch: Show after the ${long} migration\n  title "Events by region"\n  x-axis ["${long}", "نور الهدى عبد الرحمن", zero]\n  bar before [1284000, 1, 0]\n  bar after [12, 1284000, 5]\n`,
  );
  writeFileSync(
    queue,
    `xychart\n  %% @arc unit: job|jobs\n  title "Queue depth"\n  y-axis "${long}"\n  x-axis [Mon, Tue, Wed, Thu, Fri, Sat, Sun]\n  bar "${long}" [3, 2, 4, 1284000, 5, 0, 1]\n  line "last week" [1, 9, 4, 900000 "${long}", 5, 0, 1]\n`,
  );
  writeFileSync(share, `pie showData\n  title Coverage\n  "covered" : 0\n  "${long}" : 1284\n  "other" : 7\n`);
  writeFileSync(units, `pie\n  %% @arc units\n  %% @arc tone: warn\n  title Migrated\n  "${long}" : 99\n  "left" : 1\n`);

  const kit = readFileSync(join(SKILL_DIR, "components.html"), "utf8");
  const css = kit.slice(kit.indexOf("/* component: "), kit.indexOf("</style>"));
  const slots = ["before-after", "queue", "share", "units"].map((name) => `<section><h2>${name}</h2><!-- chart:${name} --></section>`).join("\n");
  const page = join(work, "page.html");
  const tmpl = readFileSync(join(SKILL_DIR, "template.html"), "utf8");
  writeFileSync(
    page,
    tmpl
      .replace("</style>", () => `${css}</style>`)
      .replace(/<main>[\s\S]*<\/main>/, () => `<main><h1>Charts</h1>${slots}</main>`),
  );

  const draw = () =>
    runCmd(process.execPath, [figure, page, "--shots", join(work, "shots"), "--chart", beforeAfter, "--chart", queue, "--chart", share, "--chart", units]);

  const first = draw();
  const firstHtml = readFileSync(page, "utf8");
  const chartCount = (firstHtml.match(/class="arc-chart"/g) ?? []).length;
  if (first.code === 0 && /^layout: ok/m.test(first.out) && chartCount === 4) {
    suite.ok("worst-case charts pass every page check");
  } else {
    suite.no("worst-case charts pass every page check", first.out);
  }

  draw();
  if (readFileSync(page, "utf8") === firstHtml) suite.ok("drawing them again changes nothing");
  else suite.no("drawing them again changes nothing");

  runCmd(process.execPath, [applyTheme, "paper", page]);
  suite.check("they pass in the paper theme", 0, "", process.execPath, [checkLayout, page]);

  writeFileSync(queue, "xychart\n  bar [1, none]\n");
  const bad = draw();
  if (bad.code === 2 && bad.out.includes("arc-chart: Error at line 2, column 11: Expected a number")) {
    suite.ok("a bad source stops with the reason");
  } else {
    suite.no("a bad source stops with the reason", `exit ${bad.code}: ${bad.out}`);
  }
});

suite.finish();
