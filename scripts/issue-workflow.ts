#!/usr/bin/env node
// Deterministic, resumable Effect CLI workflow for issue -> worktree -> scope -> verify -> proof -> review -> ship.
// Persists state to disk after every gate so restarts or rate limits resume cleanly without skipping gates.
//
//   node scripts/issue-workflow.ts --state <file> --init <issue> [--user-visible]
//   node scripts/issue-workflow.ts --state <file> --record <gate> --status <pass|fail> [--evidence <text>]
//   node scripts/issue-workflow.ts --state <file> --next
import { Console, Effect, FileSystem, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import { main, readText, stop } from "./lib.ts";

export const GATES = ["resolve", "worktree", "scope", "verify", "proof", "review", "ship"] as const;
export type Gate = (typeof GATES)[number];
export const MAX_REVIEW_ROUNDS = 2;

const GateRecord = Schema.Struct({
  status: Schema.Literals(["pass", "fail"]),
  evidence: Schema.String,
  rounds: Schema.Number,
});

const WorkflowStateSchema = Schema.Struct({
  issue: Schema.String,
  userVisible: Schema.Boolean,
  gates: Schema.Record(Schema.String, GateRecord),
});
export type WorkflowState = typeof WorkflowStateSchema.Type;

const decodeState = Schema.decodeUnknownSync(Schema.fromJsonString(WorkflowStateSchema));
const encodeState = (s: WorkflowState): string => JSON.stringify(s, null, 2) + "\n";

export const initWorkflow = (issue: string, userVisible: boolean): WorkflowState => ({
  issue,
  userVisible,
  gates: {},
});

/** Ordered required gates for this workflow. Proof is mandatory for user-visible fixes. */
export const requiredGates = (state: WorkflowState): ReadonlyArray<Gate> =>
  state.userVisible ? GATES : GATES.filter((g) => g !== "proof");

/** Next unfinished gate, or undefined when ready/complete. */
export const nextGate = (state: WorkflowState): Gate | undefined =>
  requiredGates(state).find((g) => state.gates[g]?.status !== "pass");

/** Validates whether a gate may be recorded now without skipping earlier required gates or exceeding review caps. */
export const recordGate = (
  state: WorkflowState,
  gate: Gate,
  status: "pass" | "fail",
  evidence: string,
): { readonly ok: true; readonly state: WorkflowState } | { readonly ok: false; readonly error: string } => {
  const required = requiredGates(state);
  const idx = required.indexOf(gate);
  if (idx === -1) return { ok: false, error: `gate '${gate}' is not required for this workflow` };
  for (let i = 0; i < idx; i++) {
    const prev = required[i]!;
    if (state.gates[prev]?.status !== "pass") {
      return { ok: false, error: `cannot record '${gate}' before '${prev}' passes` };
    }
  }
  const prevRounds = state.gates[gate]?.rounds ?? 0;
  const rounds = prevRounds + 1;
  if (gate === "review" && rounds > MAX_REVIEW_ROUNDS) {
    return { ok: false, error: `review exceeded ${MAX_REVIEW_ROUNDS} rounds; escalate instead of looping` };
  }
  if (gate === "proof" && status === "pass" && evidence.trim().length === 0) {
    return { ok: false, error: "proof gate requires non-empty before/after evidence" };
  }
  return {
    ok: true,
    state: {
      ...state,
      gates: {
        ...state.gates,
        [gate]: { status, evidence, rounds },
      },
    },
  };
};

/** Whether every pre-ship gate passed and shipping is permitted. */
export const canShip = (state: WorkflowState): boolean =>
  requiredGates(state)
    .filter((g) => g !== "ship")
    .every((g) => state.gates[g]?.status === "pass");

const loadState = Effect.fnUntraced(function* (file: string) {
  const raw = yield* readText(file);
  return yield* Effect.try({
    try: () => decodeState(raw),
    catch: (e) => ({ _tag: "StateDecodeError" as const, message: `invalid workflow state ${file}: ${e}` }),
  }).pipe(Effect.catch((e) => stop(e.message, 1)));
});

const command = Command.make(
  "issue-workflow",
  {
    state: Flag.String("state").pipe(Flag.withDescription("Path to durable workflow state JSON")),
    init: Flag.String("init").pipe(Flag.optional, Flag.withDescription("Initialize a workflow for this issue ID")),
    userVisible: Flag.Boolean("user-visible").pipe(Flag.withDefault(false), Flag.withDescription("Require before/after live proof gate")),
    record: Flag.Literals("record", GATES).pipe(Flag.optional, Flag.withDescription("Record a gate result")),
    status: Flag.Literals("status", ["pass", "fail"]).pipe(Flag.withDefault("pass"), Flag.withDescription("Gate verdict")),
    evidence: Flag.String("evidence").pipe(Flag.withDefault(""), Flag.withDescription("Verification or proof evidence")),
    next: Flag.Boolean("next").pipe(Flag.withDefault(false), Flag.withDescription("Print the next required gate")),
  },
  Effect.fnUntraced(function* ({ state: stateFile, init, userVisible, record, status, evidence, next }) {
    const fs = yield* FileSystem.FileSystem;

    if (Option.isSome(init)) {
      const fresh = initWorkflow(init.value, userVisible);
      yield* fs.writeFileString(stateFile, encodeState(fresh));
      yield* Console.log(`INIT ${fresh.issue} next=${nextGate(fresh) ?? "done"}`);
      return;
    }

    const current = yield* loadState(stateFile);

    if (Option.isSome(record)) {
      const res = recordGate(current, record.value, status, evidence);
      if (!res.ok) return yield* stop(`FAIL ${res.error}`, 1);
      yield* fs.writeFileString(stateFile, encodeState(res.state));
      yield* Console.log(`RECORDED ${record.value}=${status} next=${nextGate(res.state) ?? "done"}`);
      return;
    }

    if (next) {
      yield* Console.log(`NEXT ${nextGate(current) ?? "done"} canShip=${canShip(current)}`);
      return;
    }

    yield* Console.log(`STATE ${current.issue} next=${nextGate(current) ?? "done"} canShip=${canShip(current)}`);
  }),
);

if (import.meta.main) {
  main(Command.run(command, { version: "0.1.0" }));
}
