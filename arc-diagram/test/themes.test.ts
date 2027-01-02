import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import { checkAllThemesContrast, contrastRatio } from "../src/contrast.ts";
import { resolveTheme, THEME_NAMES } from "../src/themes.ts";

describe("themes & WCAG contrast", () => {
  it("resolves every curated theme in both light and dark modes", async () => {
    for (const name of THEME_NAMES) {
      const light = await Effect.runPromise(resolveTheme(name, "light"));
      const dark = await Effect.runPromise(resolveTheme(name, "dark"));
      assert.equal(light.name, name);
      assert.equal(light.mode, "light");
      assert.equal(dark.name, name);
      assert.equal(dark.mode, "dark");
    }
  });

  it("fails with ThemeNotFoundError on unknown theme", async () => {
    const res = await Effect.runPromise(Effect.result(resolveTheme("nonexistent")));
    assert.equal(res._tag, "Failure");
    assert.equal(res.failure._tag, "ThemeNotFoundError");
  });

  it("passes WCAG 2.1 contrast across all 5 themes x light/dark", async () => {
    const checks = await Effect.runPromise(checkAllThemesContrast());
    // Five text tokens on paper, ink/muted/link on the focal tint, muted on the start/end tint, the accent on a changed node, five on entity cards, three on Gantt bars/sections, and two quiet UI borders.
    assert.equal(checks.length, THEME_NAMES.length * 2 * 22);
    const failures = checks.filter((c) => !c.pass);
    assert.deepEqual(failures, []);
  });

  it("computes accurate black-on-white contrast ratio", () => {
    assert.equal(contrastRatio("#000000", "#ffffff"), 21);
    assert.equal(contrastRatio("#ffffff", "#000000"), 21);
  });
});
