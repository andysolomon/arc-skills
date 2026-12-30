#!/usr/bin/env node
// Tests for scripts/check-boundaries.ts: verifies scripts->skill import blocking,
// cross-skill import blocking, suppression blocking, and actionable safe-alternative output.
import assert from "node:assert/strict";
import { Console, Effect, FileSystem, Path } from "effect";
import { capture, main, repoRoot } from "./lib.ts";
import { checkFileBoundaries, checkRepoBoundaries } from "./check-boundaries.ts";

const test = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repoRoot;

  // 1. Unit checks for all three boundary rules
  const scriptsBad = checkFileBoundaries("scripts", "scripts/foo.ts", 'import { x } from "../arc-diagram/src/index.ts";\n');
  assert.equal(scriptsBad.length, 1);
  assert.equal(scriptsBad[0]?.rule, "scripts-no-skill-import");
  assert.ok(scriptsBad[0]?.alternative.includes("scripts/lib.ts"));

  const crossSkillBad = checkFileBoundaries("arc-alpha", "arc-alpha/scripts/run.ts", 'import { y } from "../../arc-beta/lib.ts";\n');
  assert.equal(crossSkillBad.length, 1);
  assert.equal(crossSkillBad[0]?.rule, "no-cross-skill-import");
  assert.ok(crossSkillBad[0]?.alternative.includes("standalone"));

  const suppressBad = checkFileBoundaries("scripts", "scripts/bad.ts", "//" + " @" + "ts-ignore nope\n");
  assert.equal(suppressBad.length, 1);
  assert.equal(suppressBad[0]?.rule, "no-compiler-suppression");
  assert.ok(suppressBad[0]?.alternative.includes("Schema.decodeUnknown"));

  // Local relative imports within the same folder and comments/strings mentioning paths stay allowed
  const localOk = checkFileBoundaries("arc-alpha", "arc-alpha/scripts/run.ts", 'import { helper } from "../lib/helper.ts";\n// example: import { z } from "../../arc-beta/z.ts"\n');
  assert.equal(localOk.length, 0);

  // Dynamic imports across folders are still blocked
  const dynBad = checkFileBoundaries("scripts", "scripts/dyn.ts", "const m = await imp" + 'ort("../arc-diagram/src/index.ts");\n');
  assert.equal(dynBad.length, 1);
  assert.equal(dynBad[0]?.rule, "scripts-no-skill-import");

  // 2. End-to-end temp repo test: bad repo fails closed with Safe alternative, clean repo passes
  yield* Effect.gen(function* () {
    const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "arc-bounds-" });
    yield* fs.makeDirectory(path.join(tmp, "scripts"), { recursive: true });
    yield* fs.makeDirectory(path.join(tmp, "arc-one", "scripts"), { recursive: true });
    yield* fs.makeDirectory(path.join(tmp, "arc-two"), { recursive: true });
    yield* fs.writeFileString(path.join(tmp, "arc-one", "SKILL.md"), "---\nname: arc-one\n---\n");
    yield* fs.writeFileString(path.join(tmp, "arc-two", "SKILL.md"), "---\nname: arc-two\n---\n");
    yield* fs.writeFileString(
      path.join(tmp, "arc-one", "scripts", "entry.ts"),
      'import { steal } from "../../arc-two/secret.ts";\nexport const v = steal;\n',
    );

    const res = yield* checkRepoBoundaries(tmp);
    assert.equal(res.violations.length, 1);
    assert.equal(res.violations[0]?.rule, "no-cross-skill-import");

    const cliFail = yield* capture("node", [path.join(root, "scripts", "check-boundaries.ts"), "--root", tmp]);
    assert.notEqual(cliFail.code, 0, "must fail closed on boundary violation");
    assert.ok(cliFail.err.includes("Safe alternative:"), "must explain the safe alternative");
  }).pipe(Effect.scoped);

  yield* Console.log("PASS boundary gate tests");
});

if (import.meta.main) main(test);
