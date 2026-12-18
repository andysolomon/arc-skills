import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = join(rootDir, "src", "cli.ts");

const walkFiles = (dir: string): Array<string> => {
  const out: Array<string> = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".git") continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
};

describe("arc-diagram CLI", () => {
  it("contains zero .js, .cjs, or .mjs files anywhere in arc-diagram", () => {
    const forbidden = walkFiles(rootDir).filter((file) => /\.(js|cjs|mjs)$/i.test(file));
    assert.deepEqual(forbidden, []);
  });

  it("renders a sequence example into all 4 formats with --json summary", () => {
    const outDir = mkdtempSync(join(tmpdir(), "arc-diagram-cli-"));
    try {
      const stdout = execFileSync(
        process.execPath,
        [
          cliPath,
          "render",
          join(rootDir, "examples", "cold-cache.mmd"),
          "--out-dir",
          outDir,
          "--name",
          "cold-cache",
          "--theme",
          "blueprint",
          "--mode",
          "light",
          "--json",
        ],
        { encoding: "utf8" },
      );

      const summary = JSON.parse(stdout) as {
        readonly engine: string;
        readonly theme: string;
        readonly mode: string;
        readonly written: ReadonlyArray<{ readonly format: string; readonly path: string }>;
      };

      assert.equal(summary.engine, "curated-sequence");
      assert.equal(summary.theme, "blueprint");
      assert.equal(summary.mode, "light");
      assert.equal(summary.written.length, 4);

      for (const ext of [".svg", ".drawio.svg", ".html", ".png"]) {
        const target = join(outDir, `cold-cache${ext}`);
        assert.ok(existsSync(target), `Missing expected file ${target}`);
      }
      const drawio = readFileSync(join(outDir, "cold-cache.drawio.svg"), "utf8");
      assert.match(drawio, /content="&lt;mxfile /);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("reads Mermaid flowchart from stdin and falls back cleanly", () => {
    const outDir = mkdtempSync(join(tmpdir(), "arc-diagram-stdin-"));
    try {
      const stdout = execFileSync(
        process.execPath,
        [cliPath, "render", "-", "--out-dir", outDir, "--name", "flow", "--json"],
        {
          input: "flowchart TD\n  Start --> End\n",
          encoding: "utf8",
        },
      );
      const summary = JSON.parse(stdout) as {
        readonly engine: string;
        readonly written: ReadonlyArray<{ readonly format: string }>;
      };
      assert.equal(summary.engine, "mermaid-fallback");
      assert.equal(summary.written.length, 4);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("emits -light and -dark file sets when --mode both is passed", () => {
    const outDir = mkdtempSync(join(tmpdir(), "arc-diagram-both-"));
    try {
      const stdout = execFileSync(
        process.execPath,
        [
          cliPath,
          "render",
          join(rootDir, "examples", "cold-cache.mmd"),
          "--out-dir",
          outDir,
          "--name",
          "cache",
          "--theme",
          "editorial",
          "--mode",
          "both",
          "--json",
        ],
        { encoding: "utf8" },
      );
      const summary = JSON.parse(stdout) as {
        readonly mode: string;
        readonly written: ReadonlyArray<{ readonly format: string; readonly path: string }>;
      };
      assert.equal(summary.mode, "both");
      assert.equal(summary.written.length, 8);
      for (const variant of ["light", "dark"]) {
        for (const ext of [".svg", ".drawio.svg", ".html", ".png"]) {
          assert.ok(existsSync(join(outDir, `cache-${variant}${ext}`)));
        }
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("passes check-contrast CLI command", () => {
    const stdout = execFileSync(process.execPath, [cliPath, "check-contrast"], {
      encoding: "utf8",
    });
    assert.match(stdout, /All \d+ theme contrast checks passed\./);
  });
});
