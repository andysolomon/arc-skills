import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = join(rootDir, "src", "cli.ts");
// Extensions installed on this machine stay out of the test.
process.env["XDG_CONFIG_HOME"] = join(rootDir, "test/no-config");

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
          join(rootDir, "examples", "webhook-delivery.mmd"),
          "--out-dir",
          outDir,
          "--name",
          "webhook",
          "--theme",
          "cobalt",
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
      assert.equal(summary.theme, "cobalt");
      assert.equal(summary.mode, "light");
      assert.equal(summary.written.length, 4);

      for (const ext of [".svg", ".drawio.svg", ".html", ".png"]) {
        const target = join(outDir, `webhook${ext}`);
        assert.ok(existsSync(target), `Missing expected file ${target}`);
      }
      const drawio = readFileSync(join(outDir, "webhook.drawio.svg"), "utf8");
      assert.match(drawio, /content="&lt;mxfile /);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("reads a Mermaid flowchart from stdin and draws it curated", () => {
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
      assert.equal(summary.engine, "curated-flowchart");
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
          join(rootDir, "examples", "webhook-delivery.mmd"),
          "--out-dir",
          outDir,
          "--name",
          "webhook",
          "--theme",
          "arc",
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
          assert.ok(existsSync(join(outDir, `webhook-${variant}${ext}`)));
        }
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("draws a diagram in characters: plain text once, colored text for each mode", () => {
    const outDir = mkdtempSync(join(tmpdir(), "arc-diagram-cli-"));
    try {
      const stdout = execFileSync(
        process.execPath,
        [cliPath, "render", join(rootDir, "examples", "ingest-pipeline.mmd"), "--out-dir", outDir, "--formats", "txt,ansi", "--charset", "ascii", "--mode", "both", "--json"],
        { encoding: "utf8" },
      );
      const summary = JSON.parse(stdout) as { readonly written: ReadonlyArray<{ readonly format: string; readonly path: string }> };
      assert.deepEqual(
        summary.written.map((w) => `${w.format} ${w.path.slice(outDir.length + 1)}`),
        ["ascii ingest-pipeline.txt", "ansi ingest-pipeline-light.ans", "ansi ingest-pipeline-dark.ans"],
      );
      const plain = readFileSync(join(outDir, "ingest-pipeline.txt"), "utf8");
      assert.match(plain, /^Event ingest pipeline\n\n[\x20-\x7e\n]+$/);
      assert.ok(plain.includes("| Dead letters |"));
      const [light, dark] = ["light", "dark"].map((mode) => readFileSync(join(outDir, `ingest-pipeline-${mode}.ans`), "utf8"));
      assert.notEqual(light, dark);
      // Under the colors, both are the same drawing.
      const strip = (text: string): string => text.replace(/\u001b\[[0-9;]*m/g, "");
      assert.equal(strip(light!), strip(dark!));
      assert.ok(strip(light!).includes("| Dead letters |"));
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("draws a curated diagram with --formats unicode using box-drawing characters", () => {
    const outDir = mkdtempSync(join(tmpdir(), "arc-diagram-cli-"));
    try {
      const stdout = execFileSync(
        process.execPath,
        [cliPath, "render", "-", "--out-dir", outDir, "--name", "deploy", "--formats", "unicode", "--json"],
        {
          encoding: "utf8",
          input: "flowchart TD\n  Push --> Check{Tests pass?}\n  Check -->|Yes| Deploy\n  Check -->|No| Fix\n",
        },
      );
      const summary = JSON.parse(stdout) as {
        readonly engine: string;
        readonly warnings: ReadonlyArray<string>;
        readonly written: ReadonlyArray<{ readonly format: string; readonly path: string }>;
      };
      assert.equal(summary.engine, "curated-flowchart");
      assert.deepEqual(summary.warnings, []);
      assert.deepEqual(
        summary.written.map((w) => `${w.format} ${w.path.slice(outDir.length + 1)}`),
        ["ascii deploy.txt"],
      );
      const unicode = readFileSync(join(outDir, "deploy.txt"), "utf8");
      assert.match(unicode, /[┌─│└◇▼►]/);
      for (const label of ["Push", "Tests pass?", "Yes", "No", "Deploy", "Fix"]) {
        assert.ok(unicode.includes(label), label);
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("draws Unicode, ASCII, and themed ANSI text for diagrams mermaid.js draws", () => {
    const outDir = mkdtempSync(join(tmpdir(), "arc-diagram-cli-"));
    const pie = 'pie title Pets\n  "Dogs" : 3\n  "Cats" : 2\n';
    try {
      const unicodeJson = execFileSync(
        process.execPath,
        [cliPath, "render", "-", "--out-dir", outDir, "--name", "pets", "--formats", "svg,unicode,ansi", "--mode", "both", "--json"],
        { encoding: "utf8", input: pie },
      );
      const summary = JSON.parse(unicodeJson) as {
        readonly engine: string;
        readonly warnings: ReadonlyArray<string>;
        readonly written: ReadonlyArray<{ readonly format: string; readonly path: string }>;
      };
      assert.equal(summary.engine, "mermaid-fallback");
      assert.deepEqual(summary.warnings, []);
      assert.deepEqual(
        summary.written.map((w) => `${w.format} ${w.path.slice(outDir.length + 1)}`),
        ["ascii pets.txt", "svg pets-light.svg", "ansi pets-light.ans", "svg pets-dark.svg", "ansi pets-dark.ans"],
      );
      const unicode = readFileSync(join(outDir, "pets.txt"), "utf8");
      assert.ok(unicode.includes("Dogs") && unicode.includes("Cats") && unicode.includes("█"), unicode);

      const [light, dark] = ["light", "dark"].map((mode) => readFileSync(join(outDir, `pets-${mode}.ans`), "utf8"));
      assert.notEqual(light, dark);
      const strip = (text: string): string => text.replace(/\u001b\[[0-9;]*m/g, "");
      assert.equal(strip(light!), strip(dark!));

      execFileSync(
        process.execPath,
        [cliPath, "render", "-", "--out-dir", outDir, "--name", "pets-ascii", "--formats", "ascii", "--charset", "ascii"],
        { encoding: "utf8", input: pie },
      );
      const ascii = readFileSync(join(outDir, "pets-ascii.txt"), "utf8");
      assert.match(ascii, /^[\x20-\x7e\n]+$/);
      assert.ok(ascii.includes("Dogs") && ascii.includes("#"), ascii);

      const stdout = execFileSync(
        process.execPath,
        [cliPath, "render", "-", "--out-dir", outDir, "--name", "pets-parts", "--formats", "svg,unicode,parts.json"],
        { encoding: "utf8", input: pie },
      );
      assert.match(stdout, /\[ascii\] .*pets-parts\.txt/);
      assert.match(stdout, /\[parts\.json\] not written: only a curated renderer lists a diagram's parts/);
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
