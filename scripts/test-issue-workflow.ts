#!/usr/bin/env node
// Tests scripts/issue-workflow.ts: gate ordering, proof requirement, 2-round review cap, and crash/resume durability.
import assert from "node:assert/strict";
import { Console, Effect, FileSystem, Path } from "effect";
import { capture, main, repoRoot } from "./lib.ts";
import { canShip, initWorkflow, nextGate, recordGate } from "./issue-workflow.ts";

const test = Effect.gen(function* () {
  // 1. Refuses to skip verify or proof on a user-visible issue.
  let s = initWorkflow("#42", true);
  assert.equal(nextGate(s), "resolve");
  assert.equal(canShip(s), false);

  const skipAttempt = recordGate(s, "ship", "pass", "merged");
  assert.equal(skipAttempt.ok, false);
  if (!skipAttempt.ok) assert.match(skipAttempt.error, /before 'resolve' passes/);

  for (const g of ["resolve", "worktree", "scope", "verify"] as const) {
    const r = recordGate(s, g, "pass", "ok");
    assert.equal(r.ok, true);
    if (r.ok) s = r.state;
  }
  assert.equal(nextGate(s), "proof");

  // Proof requires non-empty evidence.
  const emptyProof = recordGate(s, "proof", "pass", "   ");
  assert.equal(emptyProof.ok, false);

  const goodProof = recordGate(s, "proof", "pass", "before.png -> after.png");
  assert.equal(goodProof.ok, true);
  if (goodProof.ok) s = goodProof.state;

  // 2. Enforces 2-round review cap.
  const r1 = recordGate(s, "review", "fail", "live repro in test");
  assert.equal(r1.ok, true);
  if (r1.ok) s = r1.state;
  assert.equal(canShip(s), false);

  const r2 = recordGate(s, "review", "fail", "still fails");
  assert.equal(r2.ok, true);
  if (r2.ok) s = r2.state;

  const r3 = recordGate(s, "review", "pass", "round 3");
  assert.equal(r3.ok, false);
  if (!r3.ok) assert.match(r3.error, /exceeded 2 rounds/);

  // 3. CLI persists state across invocations (resumable after crash/rate limit).
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repoRoot;
  const cli = path.join(root, "scripts", "issue-workflow.ts");

  yield* Effect.gen(function* () {
    const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "wf-test-" });
    const stateFile = path.join(tmp, "wf.json");
    const run = (...args: ReadonlyArray<string>) => capture("node", [cli, "--state", stateFile, ...args], { cwd: root });

    assert.equal((yield* run("--init", "W-000099")).code, 0);
    // Attempting to jump straight to verify fails closed.
    assert.equal((yield* run("--record", "verify", "--status", "pass")).code, 1);
    for (const g of ["resolve", "worktree", "scope", "verify", "review"] as const) {
      assert.equal((yield* run("--record", g, "--status", "pass", "--evidence", "ok")).code, 0);
    }
    const nextRes = yield* run("--next");
    assert.equal(nextRes.code, 0);
    assert.match(nextRes.out, /NEXT ship canShip=true/);
    assert.equal((yield* run("--record", "ship", "--status", "pass", "--evidence", "PR #99")).code, 0);
    const doneRes = yield* run("--next");
    assert.match(doneRes.out, /NEXT done canShip=true/);
  }).pipe(Effect.scoped);

  yield* Console.log("PASS deterministic issue workflow (ordering, proof, review cap, resume)");
});

if (import.meta.main) main(test);
