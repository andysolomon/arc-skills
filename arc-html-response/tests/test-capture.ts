#!/usr/bin/env node
/**
 * Tests for scripts/frames.ts and the input checks of scripts/stage.ts and scripts/hairline.ts.
 * Run: node arc-html-response/tests/test-capture.ts
 */
import { existsSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSuite, needPackages, runCmd, SKILL_DIR, typecheck, withTempDir } from "./helpers.ts";

needPackages(SKILL_DIR, "page capture tests");
typecheck(SKILL_DIR);

const frames = join(SKILL_DIR, "scripts", "frames.ts");
const stage = join(SKILL_DIR, "scripts", "stage.ts");
const hairline = join(SKILL_DIR, "scripts", "hairline.ts");
const suite = createSuite();

const has = (label: string, needle: string, haystack: string) => {
  if (haystack.includes(needle)) suite.ok(label);
  else suite.no(label, haystack);
};

withTempDir("arc-capture-", (work) => {
  const kitOut = join(work, "kit.frames.html");
  runCmd(process.execPath, [frames, join(SKILL_DIR, "components.html"), "--at", "0,250", "--select", ".stacked", "--out", kitOut]);
  const sheet = readFileSync(kitOut, "utf8");
  const n = (sheet.match(/<iframe /g) ?? []).length;
  if (n === 3) suite.ok("two times plus the poster make three frames");
  else suite.no(`frame count is ${n}, want 3`);
  has("frames are labelled in ms", "<b>250 ms</b>", sheet);
  has("the last frame is the poster", "<b>poster (all settled)</b>", sheet);
  has("the poster finishes every finite animation", "finite ? timing.endTime : 0", sheet);
  has("frames scroll to --select", '&quot;.stacked&quot;', sheet);
  has("the page is escaped into srcdoc", 'srcdoc="&lt;!doctype html&gt;', sheet);
  has("the sheet says it is preview only", "for preview only", sheet);

  const statesOut = join(work, "states.frames.html");
  runCmd(process.execPath, [
    frames,
    join(SKILL_DIR, "components.html"),
    "--at",
    "0",
    "--states",
    'input[name=read-step][value="2"];.toggle .switch input',
    "--out",
    statesOut,
  ]);
  const statesSheet = readFileSync(statesOut, "utf8");
  const ns = (statesSheet.match(/<iframe /g) ?? []).length;
  if (ns === 4) suite.ok("one time, the poster and two states make four frames");
  else suite.no(`frame count is ${ns}, want 4`);
  has("state frames are labelled with their selector", "<b>state: .toggle .switch input</b>", statesSheet);
  has("a state frame checks its input before settling", "input.checked = true", statesSheet);

  const defaultOut = join(SKILL_DIR, "template.frames.html");
  try {
    runCmd(process.execPath, [frames, join(SKILL_DIR, "template.html")]);
    if (existsSync(defaultOut)) suite.ok("default output sits next to the page");
    else suite.no("no template.frames.html next to the page");
  } finally {
    rmSync(defaultOut, { force: true });
  }

  suite.check("frames: a bad time exits 2", 2, "", process.execPath, [frames, join(SKILL_DIR, "template.html"), "--at", "0,soon", "--out", join(work, "x.html")]);
  suite.check("frames: a missing page exits 2", 2, "", process.execPath, [frames, join(work, "none.html")]);
  suite.check("frames: an out-of-range width exits 2", 2, "", process.execPath, [frames, join(SKILL_DIR, "template.html"), "--width", "9000", "--out", join(work, "x.html")]);
  suite.check("frames: --help exits 0", 0, "", process.execPath, [frames, "--help"]);
  suite.check("frames: a height out of range exits 2", 2, "", process.execPath, [frames, join(SKILL_DIR, "template.html"), "--height", "50", "--out", join(work, "x.html")]);
  suite.check("frames: a flag with no value exits 2", 2, "--at needs a value", process.execPath, [frames, join(SKILL_DIR, "template.html"), "--at"]);

  // Installed skills are symlinks: every script must run through one.
  const linked = join(work, "linked");
  symlinkSync(SKILL_DIR, linked);
  const linkedOut = join(work, "linked.frames.html");
  suite.check("frames runs through a symlink", 0, "", process.execPath, [join(linked, "scripts", "frames.ts"), join(SKILL_DIR, "template.html"), "--out", linkedOut]);
  if (existsSync(linkedOut) && statSync(linkedOut).size > 0) suite.ok("the symlinked frames.ts wrote its sheet");
  else suite.no("the symlinked frames.ts wrote nothing");
  suite.check("stage runs through a symlink", 0, "", process.execPath, [join(linked, "scripts", "stage.ts"), "--help"]);
  suite.check("hairline runs through a symlink", 0, "", process.execPath, [join(linked, "scripts", "hairline.ts"), "--help"]);

  // stage.ts input validation
  suite.check("stage: --help exits 0", 0, "", process.execPath, [stage, "--help"]);
  suite.check("stage: no arguments exits 2", 2, "", process.execPath, [stage]);
  suite.check("stage: a missing --label exits 2", 2, "", process.execPath, [stage, "--stageshow", work, "--url", "http://127.0.0.1:1/", "--slug", "s", "--out", join(work, "s")]);
  suite.check("stage: a bad slug exits 2", 2, "", process.execPath, [stage, "--stageshow", work, "--url", "http://127.0.0.1:1/", "--slug", "Bad Slug", "--label", "l", "--out", join(work, "s")]);
  suite.check("stage: a compact width under 240 exits 2", 2, "", process.execPath, [stage, "--stageshow", work, "--url", "http://127.0.0.1:1/", "--slug", "s", "--label", "l", "--compact", "100", "--out", join(work, "s")]);
  suite.check("stage: a bad theme exits 2", 2, "", process.execPath, [stage, "--stageshow", work, "--url", "http://127.0.0.1:1/", "--slug", "s", "--label", "l", "--theme", "sepia", "--out", join(work, "s")]);
  suite.check("stage: a folder that isn't stageshow exits 2", 2, "", process.execPath, [stage, "--stageshow", work, "--url", "http://127.0.0.1:1/", "--slug", "s", "--label", "l", "--out", join(work, "s")]);

  writeFileSync(join(work, "package.json"), '{"name":"x"}');
  suite.check("stage: missing playwright-core says to npm install", 2, "run npm install there first", process.execPath, [
    stage,
    "--stageshow",
    work,
    "--url",
    "http://127.0.0.1:1/",
    "--slug",
    "s",
    "--label",
    "l",
    "--out",
    join(work, "s"),
  ]);

  // hairline.ts input validation
  suite.check("hairline: --help exits 0", 0, "", process.execPath, [hairline, "--help"]);
  suite.check("hairline: no arguments exits 2", 2, "", process.execPath, [hairline]);
  suite.check("hairline: a missing --desc exits 2", 2, "", process.execPath, [hairline, "--page", join(work, "p.html"), "--slug", "s", "--title", "t", "--out", join(work, "s.svg")]);
  suite.check("hairline: a bad slug exits 2", 2, "", process.execPath, [hairline, "--page", join(work, "p.html"), "--slug", "Bad Slug", "--title", "t", "--desc", "d", "--out", join(work, "s.svg")]);
  suite.check("hairline: --at outside the viewBox exits 2", 2, "", process.execPath, [hairline, "--page", join(work, "p.html"), "--slug", "s", "--title", "t", "--desc", "d", "--at", "500,10", "--out", join(work, "s.svg")]);
  suite.check("hairline: a missing page exits 2", 2, "", process.execPath, [hairline, "--page", join(work, "none.html"), "--slug", "s", "--title", "t", "--desc", "d", "--out", join(work, "s.svg")]);

  const notHl = join(work, "p.html");
  writeFileSync(notHl, "<!doctype html><p>not a figure</p>");
  suite.check("hairline: a page that isn't Hairline is refused", 2, "is not a Hairline page", process.execPath, [
    hairline,
    "--page",
    notHl,
    "--slug",
    "s",
    "--title",
    "t",
    "--desc",
    "d",
    "--out",
    join(work, "s.svg"),
  ]);
});

suite.finish();
