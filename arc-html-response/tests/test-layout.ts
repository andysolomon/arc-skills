#!/usr/bin/env node
/**
 * Breaks each rule in scripts/check-layout.ts once and sees it fail.
 * Run: node arc-html-response/tests/test-layout.ts
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSuite, needPackages, runCmd, SKILL_DIR, typecheck, withTempDir } from "./helpers.ts";

needPackages(SKILL_DIR, "page layout tests");
typecheck(SKILL_DIR);

const checkLayout = join(SKILL_DIR, "scripts", "check-layout.ts");
const suite = createSuite();

withTempDir("arc-layout-", (work) => {
  const tryCase = (label: string, wantCode: number, needle: string, css: string, body: string) => {
    const file = join(work, "page.html");
    writeFileSync(
      file,
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><style>body{margin:0;background:#fff;color:#111;font:16px sans-serif}${css}</style></head><body><main>${body}</main></body></html>`,
    );
    const res = runCmd(process.execPath, [checkLayout, file]);
    if (res.code === 3) {
      if (process.env.CI) {
        console.error(`FAIL ${res.out.trim()}`);
        process.exit(1);
      }
      console.log(`SKIP ${res.out.trim()}`);
      process.exit(0);
    }
    if (res.code === wantCode && res.out.includes(needle)) suite.ok(label);
    else suite.no(label, res.out);
  };

  tryCase("a plain page passes", 0, "ok  layout", "", "<h1>Hello</h1><p>Text</p>");
  tryCase("a wide box fails", 1, "scrolls sideways", ".w{width:600px}", '<div class="w">wide</div>');
  tryCase(
    "a child overflowing its bordered box fails",
    1,
    "overflows its box",
    ".card{width:240px;padding:16px;border:1px solid #111;display:grid}.item{display:flex;justify-content:space-between;gap:12px}.k{white-space:nowrap}",
    '<div class="card"><div class="item"><span>arc-system-architecture</span><span class="k">layout.ts, legend.ts, normalize.ts</span></div></div>',
  );
  tryCase("a wide table in its own scroller passes", 0, "ok  layout", ".s{overflow-x:auto}.w{width:900px}", '<div class="s"><div class="w">wide</div></div>');
  tryCase("clipped text fails", 1, "text is cut off", ".c{width:60px;overflow:hidden;white-space:nowrap}", '<p class="c">a long line of text that does not fit</p>');
  tryCase("faint text fails", 1, "contrast", ".f{color:#bbb}", '<p class="f">faint</p>');
  tryCase("faint text in dark only fails, and names the view", 1, "320 dark", "@media (prefers-color-scheme:dark){body{background:#000}}", "<p>dark on dark</p>");
  tryCase("shrunken SVG text fails", 1, "text renders at", "svg{width:100%}", '<svg viewBox="0 0 2000 200"><text x="10" y="50" font-size="14">tiny</text></svg>');
  tryCase(
    "arc-diagram in .dd-wrap passes",
    0,
    "ok  layout",
    ".dd-wrap{width:100%;overflow-x:auto}.dd-wrap>svg[data-arc-diagram]{display:block;max-width:none;height:auto}",
    '<div class="dd-wrap"><svg data-arc-diagram="flowchart" viewBox="0 0 688 100" width="688" height="100"><text x="10" y="50" font-size="10.5">DB</text></svg></div>',
  );
  tryCase(
    "shrunken arc-diagram fails",
    1,
    "text renders at",
    "svg{width:100%;height:auto}",
    '<svg data-arc-diagram="flowchart" viewBox="0 0 688 100" width="688" height="100"><text x="10" y="50" font-size="10.5">Ingest</text></svg>',
  );
  tryCase("tiny svg text fails", 1, "text renders at", "", '<svg width="100" height="40" viewBox="0 0 100 40"><text x="5" y="25" font-size="8.5">too small</text></svg>');
  tryCase("a kit block without its CSS fails", 1, "no CSS on the page for .stats", "", '<div class="stats">1</div>');
  tryCase("a kit block with its CSS passes", 0, "ok  layout", ".stats{display:flex}", '<div class="stats">1</div>');
  tryCase(
    "a diagram wider than a phone passes with a note",
    0,
    "note: a diagram is wider than a phone",
    ".dd-wrap{overflow-x:auto}.dd{width:100%;min-width:680px}",
    '<div class="dd-wrap"><svg class="dd" viewBox="0 0 680 80"></svg></div>',
  );
  tryCase("a page error fails", 1, "page error: Error: boom", "", '<p>x</p><script>throw new Error("boom")</script>');
  tryCase("large text may be 3:1", 0, "ok  layout", ".b{font-size:30px;color:#888}", '<p class="b">large</p>');
  tryCase("small text of 3:1 fails", 1, "contrast", ".b{font-size:16px;color:#888}", '<p class="b">small</p>');
  tryCase("text under 9 px fails", 1, "text renders at 6.0px", ".t{font-size:6px}", '<p class="t">tiny</p>');

  const plain = join(work, "plain.html");
  writeFileSync(plain, '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><style>body{background:#fff;color:#111}</style></head><body><main><h1>Hello</h1></main></body></html>');

  suite.check("no page is a usage error", 2, "usage: check-layout.ts", process.execPath, [checkLayout]);
  suite.check("a missing page is a usage error", 2, "usage: check-layout.ts", process.execPath, [checkLayout, join(work, "none.html")]);
  suite.check(
    "a browser that can't start is NOT_RUN",
    3,
    "NOT_RUN layout",
    process.execPath,
    [checkLayout, plain],
    { ...process.env, CHROME_PATH: "/nonexistent/chrome" },
  );

  const shots = join(work, "shots");
  suite.check("--shots writes six screenshots", 0, "ok  layout", process.execPath, [checkLayout, plain, "--shots", shots]);
  const pngs = readdirSync(shots).filter((f) => /^(320|390|728)-(dark|light)\.png$/.test(f));
  if (pngs.length === 6) suite.ok("the screenshots are named <width>-<scheme>.png");
  else suite.no("the screenshots are named <width>-<scheme>.png", pngs.join(", "));

  const worstScript = join(SKILL_DIR, "tests", "worst-case.ts");
  suite.check("worst-case.ts with no path is a usage error", 2, "usage: node tests/worst-case.ts", process.execPath, [worstScript]);

  const worst = join(work, "worst.html");
  runCmd(process.execPath, [worstScript, worst]);
  suite.check("worst-case page", 0, "", process.execPath, [checkLayout, worst]);

  const wide = join(work, "wide.html");
  writeFileSync(wide, readFileSync(worst, "utf8").replace("</style>", "body{letter-spacing:.2em}</style>"));
  suite.check("worst-case page in a wider font", 0, "", process.execPath, [checkLayout, wide]);

  for (const name of ["template", "components", "scripted"] as const) {
    suite.check(`${name}.html`, 0, "", process.execPath, [checkLayout, join(SKILL_DIR, `${name}.html`)]);
  }
});

suite.finish();
