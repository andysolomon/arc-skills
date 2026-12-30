#!/usr/bin/env node
/**
 * Tests for themes: scripts/apply-theme.ts, scripts/check-theme.ts, and theme rules in scripts/lint.ts.
 * Run: node arc-html-response/tests/test-themes.ts
 */
import { copyFileSync, existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createSuite, needPackages, runCmd, SKILL_DIR, typecheck, withTempDir } from "./helpers.ts";

needPackages(SKILL_DIR, "page theme tests");
typecheck(SKILL_DIR);

const lint = join(SKILL_DIR, "scripts", "lint.ts");
const apply = join(SKILL_DIR, "scripts", "apply-theme.ts");
const check = join(SKILL_DIR, "scripts", "check-theme.ts");
const suite = createSuite();

withTempDir("arc-themes-", (work) => {
  const themeFiles = readdirSync(join(SKILL_DIR, "themes")).filter((f) => f.endsWith(".css"));
  for (const tf of themeFiles) {
    const name = basename(tf, ".css");
    const outPage = join(work, `${name}.html`);
    const outKit = join(work, `${name}-kit.html`);
    suite.check(`${name}-apply-template`, 0, `apply-theme: ${name}`, process.execPath, [apply, name, join(SKILL_DIR, "template.html"), outPage]);
    suite.check(`${name}-template-lint`, 0, "PASS", process.execPath, [lint, outPage]);
    suite.check(`${name}-template-tokens`, 0, "PASS", process.execPath, [check, outPage]);
    runCmd(process.execPath, [apply, name, join(SKILL_DIR, "components.html"), outKit]);
    suite.check(`${name}-kit-lint`, 0, "PASS", process.execPath, [lint, outKit]);
    suite.check(`${name}-kit-tokens`, 0, "PASS", process.execPath, [check, outKit]);
    suite.check(`${name}-apply-twice`, 1, "already has a theme", process.execPath, [apply, name, outPage, join(work, `${name}-again.html`)]);
  }

  suite.check("unknown-theme-apply", 1, 'no theme "neon"', process.execPath, [apply, "neon", join(SKILL_DIR, "template.html"), join(work, "neon.html")]);

  const paperHtml = readFileSync(join(work, "paper.html"), "utf8");
  const templateHtml = readFileSync(join(SKILL_DIR, "template.html"), "utf8");

  const badLink = join(work, "paper-badlink.html");
  writeFileSync(badLink, paperHtml.replace('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>', '<link rel="stylesheet" href="https://example.com/x.css">'));
  suite.check("paper-other-link", 1, "not one of the paper theme's font links", process.execPath, [lint, badLink]);

  const noFonts = join(work, "paper-nofonts.html");
  writeFileSync(noFonts, paperHtml.split("\n").filter((l) => !l.includes("<link ")).join("\n"));
  suite.check("paper-no-fonts", 0, "without its font links", process.execPath, [lint, noFonts]);

  const arcLink = join(work, "arc-link.html");
  writeFileSync(arcLink, templateHtml.replace(/<title>([^<]*)<\/title>/, '<title>$1</title><link rel="preconnect" href="https://fonts.googleapis.com">'));
  suite.check("default-link", 1, "<link> is blocked", process.execPath, [lint, arcLink]);

  const neonMarker = join(work, "neon-marker.html");
  writeFileSync(neonMarker, paperHtml.replace("/* theme: paper.", "/* theme: neon."));
  suite.check("unknown-theme-lint", 1, 'theme "neon" has no themes/neon.css', process.execPath, [lint, neonMarker]);
  suite.check("unknown-theme-tokens", 1, "has no themes/neon.css", process.execPath, [check, neonMarker]);

  const paperBlue = join(work, "paper-blue.html");
  writeFileSync(paperBlue, paperHtml.replace("--blue:light-dark(#2B5FD3,#7AA9F7);", "--blue:light-dark(#0000ff,#7AA9F7);"));
  suite.check("paper-changed-token", 1, "--blue is light-dark(#0000ff,#7AA9F7)", process.execPath, [check, paperBlue]);

  const paperNoAmber = join(work, "paper-noamber.html");
  writeFileSync(paperNoAmber, paperHtml.split("\n").filter((l) => !l.includes("--amber:")).join("\n"));
  suite.check("paper-dropped-token", 1, "--amber is missing", process.execPath, [check, paperNoAmber]);

  const paperNoRules = join(work, "paper-norules.html");
  writeFileSync(paperNoRules, paperHtml.replace("/* theme rules: paper", "/* rules"));
  suite.check("paper-no-rules", 1, "theme rules block", process.execPath, [check, paperNoRules]);
  suite.check("no-marker", 1, "no /* theme: <name> */ marker", process.execPath, [check, join(SKILL_DIR, "template.html")]);

  // apply-theme.ts error handling
  suite.check("apply-no-args", 2, "usage: node apply-theme.ts", process.execPath, [apply]);
  suite.check("apply-one-arg", 2, "usage: node apply-theme.ts", process.execPath, [apply, "paper"]);

  const noRoot = join(work, "noroot.html");
  writeFileSync(noRoot, "<style>body{color:red}</style>");
  suite.check("apply-no-root", 1, "has no :root token block", process.execPath, [apply, "paper", noRoot, join(work, "x.html")]);

  const noStyle = join(work, "nostyle.html");
  writeFileSync(noStyle, templateHtml.replace("</style>", ""));
  suite.check("apply-no-style", 1, "has no </style>", process.execPath, [apply, "paper", noStyle, join(work, "x.html")]);

  const unbalanced = join(work, "unbalanced.html");
  writeFileSync(unbalanced, ":root{--a:1");
  suite.check("apply-unbalanced", 1, "unbalanced braces", process.execPath, [apply, "paper", unbalanced, join(work, "x.html")]);
  suite.check("apply-missing-input", 1, `cannot read ${join(work, "none.html")}`, process.execPath, [apply, "paper", join(work, "none.html"), join(work, "x.html")]);

  const inplace = join(work, "inplace.html");
  copyFileSync(join(SKILL_DIR, "template.html"), inplace);
  suite.check("apply-in-place", 0, `apply-theme: paper on ${inplace}`, process.execPath, [apply, "paper", inplace]);
  suite.check("in-place-tokens", 0, "PASS", process.execPath, [check, inplace]);

  // check-theme.ts usage and symlink
  suite.check("check-no-args", 2, "usage: node check-theme.ts", process.execPath, [check]);
  suite.check("check-help", 0, "usage: node check-theme.ts", process.execPath, [check, "--help"]);
  suite.check("check-missing-file", 1, "file not found", process.execPath, [check, join(work, "none.html")]);
  suite.check("check-several", 1, `FAIL ${paperBlue}`, process.execPath, [check, join(work, "paper.html"), paperBlue]);

  const linked = join(work, "linked");
  symlinkSync(SKILL_DIR, linked);
  suite.check("check-through-symlink", 1, "rules block", process.execPath, [join(linked, "scripts", "check-theme.ts"), paperNoRules]);

  // Compare paper theme tokens against arc-plan-design's paper slide tokens
  const planDir = resolve(SKILL_DIR, "..", "arc-plan-design");
  const planThemes = join(planDir, "scripts", "themes.ts");
  if (existsSync(planThemes)) {
    if (!existsSync(join(planDir, "node_modules"))) {
      const inst = runCmd("npm", ["ci", "--no-audit", "--no-fund"], { cwd: planDir });
      if (inst.code !== 0) {
        if (process.env.CI) suite.no("paper-matches-plan-look: cannot install arc-plan-design packages", inst.out);
        else console.log("SKIP paper-matches-plan-look: run npm install in arc-plan-design");
        return;
      }
    }
    const cmpScript = `
      import { readThemeNow, rootTokens } from ${JSON.stringify(planThemes)};
      import { readFileSync } from "node:fs";
      import { tokensAfter } from ${JSON.stringify(check)};
      const SLIDE_TOKENS = rootTokens((await readThemeNow("paper")).slideTokens);
      const paper = tokensAfter(readFileSync(${JSON.stringify(join(SKILL_DIR, "themes", "paper.css"))}, "utf8"), /\\/\\*\\s*theme:/);
      const norm = (v) => (v ?? "missing").replace(/\\s+/g, "").replace(/'/g, '"');
      const bad = Object.entries(SLIDE_TOKENS)
        .filter(([k, v]) => norm(paper?.get(k)) !== norm(v))
        .map(([k, v]) => k + " paper=" + paper?.get(k) + " plan=" + norm(v));
      console.log(bad.length ? "DRIFT " + bad.join("; ") : "SAME");
    `;
    suite.check("paper-matches-plan-look", 0, "SAME", process.execPath, ["--input-type=module", "-e", cmpScript]);
  } else {
    console.log("SKIP paper-matches-plan-look: arc-plan-design not installed next to this skill");
  }
});

suite.finish();
