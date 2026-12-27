/**
 * Tests the pure parts of the plan lint and the theme reader. Offline, no model. The page-level
 * tests are in test-lint.sh, which runs this file too.
 *
 *   bash arc-plan-design/tests/test-lint.sh
 */
import { test } from "node:test";
import { NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Option, Path } from "effect";
import { equals, isFalse, isNull, isTrue } from "effect/testing/Assert";
import { applyTheme, TOKEN_BLOCK } from "../scripts/apply-theme.ts";
import { lint, stripGuardedMotion, type ThemeSet } from "../scripts/lint.ts";
import { skillFolder } from "../scripts/lib.ts";
import { isSlides, pageTheme, parseTheme, readTheme, rootTokens, themeNames } from "../scripts/themes.ts";

const live = <A, E>(body: Effect.Effect<A, E, NodeServices.NodeServices>) => Effect.runPromise(Effect.provide(body, NodeServices.layer));
const it = <A, E>(name: string, body: () => Effect.Effect<A, E, NodeServices.NodeServices>, skip: string | false = false) =>
  test(name, { skip }, () => live(Effect.suspend(body)).then(() => undefined));

const skill = await live(skillFolder);
const names = await live(themeNames);
const arc = (await live(readTheme("arc")))!;
const paper = (await live(readTheme("paper")))!;
const themes = (named: "arc" | "paper" | null): ThemeSet => ({ names, named: named === "paper" ? paper : named === "arc" ? arc : null, fallback: arc });

const css = "/* theme: arc. */\n:root{--a: 1px; --b:2px;}\n";

test("themes: arc and paper are there, sorted", () => equals(names, ["arc", "paper"]));
test("themes: a name that is not a theme is null", () => live(readTheme("neon")).then((t) => isNull(t)));
test("themes: a name with a dot or a slash is null, whatever is on the disk", () => live(readTheme("../arc")).then((t) => isNull(t)));
test("themes: a file with no tokens part is not a theme", () => isTrue(Option.isNone(parseTheme("/* just a comment */"))));
test("themes: slide tokens default to the tokens", () => {
  const t = Option.getOrThrow(parseTheme("/* ---- theme tokens ---- */\n:root{--a:1;}\n"));
  equals(t.slideTokens, t.tokens);
  equals(t.rules, "");
  equals(t.links, []);
});
test("themes: paper has font links and arc has none", () => {
  isTrue(paper.links.length === 3);
  equals(arc.links.length, 0);
});
test("rootTokens: the declarations of the first :root, comments ignored", () => equals(rootTokens(css), { "--a": "1px", "--b": "2px" }));
test("pageTheme: from the theme comment, or paper from the old look comment, or null", () => {
  equals(pageTheme("/* theme: arc. x */"), "arc");
  equals(pageTheme("/* look: arc-plan-design (look.md). */"), "paper");
  isNull(pageTheme("<p>hi</p>"));
});
test("isSlides: only in the style block", () => {
  isTrue(isSlides("<style>/* layout: slides */</style>"));
  isFalse(isSlides("<p>layout: slides</p><style>a{}</style>"));
});
test("stripGuardedMotion: removes the guarded block, nested braces included, and keeps the rest", () => {
  const out = stripGuardedMotion("a{x:1}@media (prefers-reduced-motion: no-preference){b{animation:a 1s}@keyframes k{to{opacity:1}}}c{y:2}");
  equals(out, "a{x:1}c{y:2}");
});
test("lint: a bare page fails for its theme, its style block and its tokens", () => {
  const { fails } = lint("<p>hi</p>", themes(null));
  isTrue(fails.some((f) => f.startsWith("no /* theme: <name> */")));
  isTrue(fails.some((f) => f === "expected one <style> block, found 0"));
});
test("lint: a theme the page names but nobody wrote fails and falls back to arc", () => {
  const { fails } = lint("/* theme: neon. */<style>:root{}</style>", themes(null));
  isTrue(fails.some((f) => f === 'theme "neon" has no themes/neon.css (have: arc, paper)'));
  isTrue(fails.some((f) => f.startsWith("<link>") === false && f.includes("token --bg is missing")));
});
test("lint: the line of a placeholder is counted", () => isTrue(lint("a\nb\n{{x}}", themes("arc")).fails[0]?.includes("line 3") ?? false));

it("applyTheme: arc to paper and back leaves a page as it was", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const page = yield* fs.readFileString(path.join(skill, "sheet.html"));
    isTrue(TOKEN_BLOCK.test(page));
    equals(applyTheme(applyTheme(page, paper), arc), page);
  }));

// Arc's values are arc-design's, when that skill sits next to this one.
const tokens = `${skill}/../arc-design/tokens.css`;
const hasTokens = await live(Effect.flatMap(FileSystem.FileSystem, (fs) => fs.exists(tokens)));
it("arc matches arc-design", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const text = (yield* fs.readFileString(tokens)).replace(/\/\*[\s\S]*?\*\//g, "");
    const [darkCss = "", lightCss = ""] = text.split(/@media[^{]*light[^{]*\{/);
    const decls = (c: string): Record<string, string> =>
      Object.fromEntries([...c.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1] ?? "", m[2] ?? ""]));
    const [dark, light, have] = [decls(darkCss), decls(lightCss), rootTokens(arc.tokens)];
    const squash = (v: string | undefined) => (v ?? "missing").replace(/\s+/g, "");
    const bad: Array<string> = [];
    for (const t of ["--bg", "--fg", "--dim", "--line", "--surface", "--hi", "--ok", "--bad", "--sans", "--mono", "--ease"]) {
      const want = light[t] ? `light-dark(${light[t]},${dark[t]})` : dark[t];
      if (squash(have[t]) !== squash(want)) bad.push(`${t} is ${have[t]}, arc-design says ${want}`);
    }
    equals(bad, []);
  }), hasTokens ? false : "arc-design is not next to this skill");
