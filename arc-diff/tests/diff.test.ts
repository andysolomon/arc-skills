/** Property and unit tests: every +/- bar reads back to its real count and nothing draws off-canvas. */
import { Effect, FileSystem, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { equals, includes, isTrue, match, notMatch } from "effect/testing/Assert";
import {
  computeInlineDiff,
  diffCss,
  DiffSourceError,
  embedDiffs,
  pairSplitLines,
  parseDiff,
  renderFragment,
  renderPage,
  renderSvg,
  SlotError,
} from "../src/index.ts";
import { renderPng } from "../src/png.ts";
import { all, holds, it, plain, syntheticDiff } from "./helpers.ts";

const near = (actual: number, wanted: number, slack: number, what: string) =>
  isTrue(Math.abs(actual - wanted) <= slack, `${what}: drawn ${actual}, wanted ${wanted}`);

const numAttr = (tag: string, name: string) => Number(new RegExp(`\\b${name}="([^"]*)"`).exec(tag)![1]);

it("every file's + and - bar scales to its exact line counts in both HTML and SVG", () =>
  holds(syntheticDiff, ({ files, source }) =>
    Effect.gen(function* () {
      const html = yield* renderFragment(source);
      const svg = yield* renderSvg(source, { theme: "arc", mode: "light", width: 720 });
      const maxTotal = Math.max(1, ...files.map((f) => f.adds.length + f.dels.length));

      // Read back HTML summary row CSS variables (--add and --del).
      const htmlRows = all(/class="ad-sum-row[^"]*" style="--i:\d+;--add:([\d.]+);--del:([\d.]+)"/g, html);
      equals(htmlRows.length, files.length);
      htmlRows.forEach(([, addPct, delPct], i) => {
        near(Number(addPct), (files[i]!.adds.length / maxTotal) * 100, 0.002, `html add bar ${i}`);
        near(Number(delPct), (files[i]!.dels.length / maxTotal) * 100, 0.002, `html del bar ${i}`);
      });

      // Read back SVG summary track and bar widths (first `files.length` tracks after optional header pill).
      const summarySvg = yield* renderSvg(source, { theme: "arc", mode: "light", width: 720, view: "summary" });
      const summaryTracks = all(
        /<rect class="ads-track"([^>]*)>(?:<\/rect>)?((?:<rect class="ads-bar-(?:add|del)"[^>]*>(?:<\/rect>)?)*)/g,
        summarySvg,
      );
      // First track is the header pill when totalChanges > 0, remaining tracks are per-file summary bars.
      const totalChanges = files.reduce((s, f) => s + f.adds.length + f.dels.length, 0);
      const fileTracks = totalChanges > 0 ? summaryTracks.slice(1) : summaryTracks;
      equals(fileTracks.length, files.length);

      fileTracks.forEach(([, trackAttrs, barsHtml], i) => {
        const trackW = numAttr(trackAttrs!, "width");
        const addMatch = /<rect class="ads-bar-add"([^>]*)>/.exec(barsHtml!);
        const delMatch = /<rect class="ads-bar-del"([^>]*)>/.exec(barsHtml!);
        const expectedAdd = files[i]!.adds.length === 0 ? 0 : Math.max(2, (files[i]!.adds.length / maxTotal) * trackW);
        const expectedDel = files[i]!.dels.length === 0 ? 0 : Math.max(2, (files[i]!.dels.length / maxTotal) * trackW);
        if (expectedAdd === 0) equals(addMatch, null);
        else near(numAttr(addMatch![1]!, "width"), Math.min(expectedAdd, trackW), 0.05, `svg add bar ${i}`);
        if (expectedDel === 0) equals(delMatch, null);
        else {
          const gap = expectedAdd > 0 && expectedAdd + expectedDel + 1.5 <= trackW ? 1.5 : 0;
          const clamped = Math.min(expectedDel, Math.max(0, trackW - expectedAdd - gap));
          near(numAttr(delMatch![1]!, "width"), clamped, 0.05, `svg del bar ${i}`);
        }
      });

      // Every SVG rect and line stays inside the viewBox (nothing off-canvas).
      for (const drawn of [svg, summarySvg]) {
        const vb = /viewBox="0 0 (\d+) (\d+)"/.exec(drawn);
        isTrue(vb !== null, "svg has viewBox");
        const [vw, vh] = [Number(vb![1]), Number(vb![2])];
        for (const [, attrs] of all(/<rect\b([^>]*)>/g, drawn)) {
          const x = numAttr(attrs!, "x");
          const y = numAttr(attrs!, "y");
          const w = numAttr(attrs!, "width");
          const h = numAttr(attrs!, "height");
          isTrue(x >= -0.01 && y >= -0.01 && x + w <= vw + 0.01 && y + h <= vh + 0.01, `rect off-canvas: ${attrs}`);
        }
        for (const [, attrs] of all(/<line\b([^>]*)>/g, drawn)) {
          const x1 = numAttr(attrs!, "x1");
          const y1 = numAttr(attrs!, "y1");
          const x2 = numAttr(attrs!, "x2");
          const y2 = numAttr(attrs!, "y2");
          isTrue(x1 >= -0.01 && x2 <= vw + 0.01 && y1 >= -0.01 && y2 <= vh + 0.01, `line off-canvas: ${attrs}`);
        }
      }
    }),
  ));

it("parses unified diffs with added, deleted, modified, renamed, binary, and no-newline markers", () =>
  Effect.gen(function* () {
    const sample = [
      "Subject: [PATCH] Tighten retry cap",
      "",
      "diff --git a/src/retry.ts b/src/retry.ts",
      "--- a/src/retry.ts",
      "+++ b/src/retry.ts",
      "@@ -1,3 +1,4 @@ export function retry",
      " const base = 100;",
      "-return base * n;",
      "+const capped = Math.min(n, 5);",
      "+return base * capped;",
      "\\ No newline at end of file",
      "diff --git a/old.ts b/new.ts",
      "rename from old.ts",
      "rename to new.ts",
      "diff --git a/logo.png b/logo.png",
      "Binary files a/logo.png and b/logo.png differ",
    ].join("\n");

    const spec = yield* parseDiff(sample);
    equals(spec.title, "Tighten retry cap");
    equals(spec.files.length, 3);
    equals(spec.totalAdditions, 2);
    equals(spec.totalDeletions, 1);
    equals(spec.files[0]!.status, "modified");
    equals(spec.files[0]!.hunks[0]!.lines.at(-1)!.noNewline, true);
    equals(spec.files[1]!.status, "renamed");
    equals(spec.files[1]!.path, "old.ts -> new.ts");
    equals(spec.files[2]!.binary, true);
  }));

it("parses bare ---/+++ diffs and git diff --numstat tables", () =>
  Effect.gen(function* () {
    const bare = ["--- a/foo.ts\t2026-12-30", "+++ b/foo.ts\t2026-12-31", "@@ -1 +1 @@", "-old", "+new"].join("\n");
    const bareSpec = yield* parseDiff(bare);
    equals(bareSpec.files.length, 1);
    equals(bareSpec.files[0]!.path, "foo.ts");
    equals(bareSpec.totalAdditions, 1);
    equals(bareSpec.totalDeletions, 1);

    const numstat = ["12\t4\tsrc/a.ts", "-\t-\timg/hero.png", "3\t0\tsrc/{old.ts => new.ts}"].join("\n");
    const statSpec = yield* parseDiff(numstat);
    equals(statSpec.hasHunks, false);
    equals(statSpec.files.length, 3);
    equals(statSpec.files[0]!.additions, 12);
    equals(statSpec.files[0]!.deletions, 4);
    equals(statSpec.files[1]!.binary, true);
    equals(statSpec.files[2]!.status, "renamed");
    equals(statSpec.files[2]!.path, "src/old.ts -> new.ts");
  }));

it("highlights exact changed tokens inline and pairs split rows cleanly", () =>
  Effect.sync(() => {
    const [oldSpans, newSpans] = computeInlineDiff("return base * n;", "return base * capped;");
    isTrue(oldSpans.some((s) => s.changed && s.text === "n"));
    isTrue(newSpans.some((s) => s.changed && s.text === "capped"));
    isTrue(oldSpans.some((s) => !s.changed && s.text.includes("return base * ")));

    // Completely unrelated lines should not produce noisy inline boxes.
    const [uOld, uNew] = computeInlineDiff("alpha beta gamma", "12345 67890 !@#");
    equals(uOld.some((s) => s.changed), false);
    equals(uNew.some((s) => s.changed), false);

    // Split pairing lines up consecutive deletions and additions side by side.
    const rows = pairSplitLines([
      { kind: "context", text: "a", oldLine: 1, newLine: 1, spans: [{ text: "a", changed: false }] },
      { kind: "del", text: "b1", oldLine: 2, newLine: undefined, spans: [{ text: "b1", changed: false }] },
      { kind: "del", text: "b2", oldLine: 3, newLine: undefined, spans: [{ text: "b2", changed: false }] },
      { kind: "add", text: "c1", oldLine: undefined, newLine: 2, spans: [{ text: "c1", changed: false }] },
    ]);
    equals(rows.length, 3);
    equals(rows[0]!.left?.text, "a");
    equals(rows[0]!.right?.text, "a");
    equals(rows[1]!.left?.text, "b1");
    equals(rows[1]!.right?.text, "c1");
    equals(rows[2]!.left?.text, "b2");
    equals(rows[2]!.right, undefined);
  }));

it("supports split layout, view modes, maxLines truncation, and HTML escaping", () =>
  Effect.gen(function* () {
    const diff = [
      "diff --git a/src/xss.ts b/src/xss.ts",
      "--- a/src/xss.ts",
      "+++ b/src/xss.ts",
      "@@ -1,3 +1,3 @@",
      "-const tag = '<script>alert(1)</script>';",
      "+const tag = '&lt;safe&gt;';",
      " const a = 1;",
      " const b = 2;",
    ].join("\n");

    const splitHtml = yield* renderPage(diff, { theme: "arc", mode: "dark", layout: "split", maxLines: 2 });
    notMatch(splitHtml, /<script>/);
    includes(splitHtml, 'data-arc-layout="split"');
    includes(splitHtml, "2 more lines omitted");
    includes(plain(splitHtml), "<script>alert(1)</script>");

    const splitSvg = yield* renderSvg(diff, { theme: "arc", mode: "dark", layout: "split", width: 800, maxLines: 2 });
    includes(splitSvg, 'data-arc-layout="split"');
    includes(splitSvg, "2 more lines omitted");

    const hunksOnly = yield* renderFragment(diff, { view: "hunks" });
    includes(hunksOnly, 'data-arc-diff="hunks"');
    notMatch(hunksOnly, /class="ad-summary"/);
  }));

it("embeds diffs into an HTML page idempotently and fails clearly on bad slots", () =>
  Effect.gen(function* () {
    const diff = "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n";
    const page = "<!doctype html><html><head><style>body{}</style></head><body><!-- diff:fix --></body></html>";
    const once = yield* embedDiffs(page, new Map([["fix", diff]]));
    includes(once, "/* arc-diff */");
    includes(once, "<!-- end diff:fix -->");
    includes(once, 'id="diff-fix-file-0"');
    const twice = yield* embedDiffs(once, new Map([["fix", diff]]));
    equals(twice, once);

    const missing = yield* Effect.flip(embedDiffs("<html><head></head><body></body></html>", new Map([["fix", diff]])));
    equals(missing instanceof SlotError, true);
    includes(missing.message, "<!-- diff:fix -->");
  }));

it("rejects empty or non-diff input with DiffSourceError", () =>
  Effect.gen(function* () {
    const emptyErr = yield* Effect.flip(parseDiff("   \n\t "));
    equals(emptyErr instanceof DiffSourceError, true);
    const junkErr = yield* Effect.flip(parseDiff("hello world\nnot a diff"));
    equals(junkErr instanceof DiffSourceError, true);
  }));

it("renders crisp PNG bytes from SVG and runs CLI render + embed end to end", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "arc-diff-test-" });
    const here = path.dirname(yield* path.fromFileUrl(new URL(import.meta.url)));
    const cli = path.join(here, "../src/cli.ts");
    const example = path.join(here, "../examples/retry-backoff.diff");

    // Direct PNG check.
    const rawExample = yield* fs.readFileString(example);
    const png = yield* renderPng(yield* renderSvg(rawExample, { theme: "arc", mode: "dark", width: 720 }));
    equals([...png.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);

    // CLI render.
    const outDir = path.join(dir, "out");
    const proc = yield* spawner.spawn(
      ChildProcess.make("node", [cli, "render", example, "-o", outDir, "-f", "html,svg,png,fragment", "-m", "dark"]),
    );
    const code = yield* proc.exitCode;
    equals(Number(code), 0);
    for (const ext of ["html", "svg", "png", "fragment.html"]) {
      isTrue(yield* fs.exists(path.join(outDir, `retry-backoff.${ext}`)), `missing ${ext}`);
    }

    // CLI embed.
    const pagePath = path.join(dir, "page.html");
    yield* fs.writeFileString(pagePath, "<!doctype html><html><head><style></style></head><body><!-- diff:retry-backoff --></body></html>");
    const embedProc = yield* spawner.spawn(ChildProcess.make("node", [cli, "embed", pagePath, example]));
    equals(Number(yield* embedProc.exitCode), 0);
    includes(yield* fs.readFileString(pagePath), "data-arc-diff=");

    // CLI render with --mode both, --focal, --dots, --framed.
    const bothDir = path.join(dir, "both");
    const bothProc = yield* spawner.spawn(
      ChildProcess.make("node", [cli, "render", example, "-o", bothDir, "-t", "cobalt", "-m", "both", "--focal", "retry.ts", "--dots", "--framed", "-f", "html,svg"]),
    );
    equals(Number(yield* bothProc.exitCode), 0);
    for (const file of ["retry-backoff-light.svg", "retry-backoff-dark.svg", "retry-backoff-light.html", "retry-backoff-dark.html"]) {
      isTrue(yield* fs.exists(path.join(bothDir, file)), `missing ${file}`);
    }
    const focalSvg = yield* fs.readFileString(path.join(bothDir, "retry-backoff-dark.svg"));
    includes(focalSvg, "ads-card-border-focal");
    includes(focalSvg, 'id="ad-dots"');
    includes(focalSvg, "LEGEND");

    // CLI error returns exit code 2.
    const badPath = path.join(dir, "bad.diff");
    yield* fs.writeFileString(badPath, "just plain prose, no diff");
    const badProc = yield* spawner.spawn(ChildProcess.make("node", [cli, "render", badPath, "-o", outDir]));
    equals(Number(yield* badProc.exitCode), 2);
  }));

it("diffCss adopts arc-design page and motion tokens when embedded", () =>
  Effect.sync(() => {
    const css = diffCss({ theme: "page", mode: "auto" });
    includes(css, "var(--ok,");
    includes(css, "var(--bad,");
    includes(css, "var(--hi,");
    includes(css, "var(--on-hi,");
    includes(css, "var(--surface,");
    includes(css, "var(--t-enter,");
    includes(css, "var(--ease,");
    includes(css, "var(--stagger,");
    match(css, /@media \(prefers-color-scheme:dark\)/);
  }));
