# Assertions

Read this before writing a case's `assertions`. Field names come from `src/evals/types.ts` in the arc-skill-eval repo.

## Deterministic first

Cheap and reliable. Use one whenever a script can decide.

| Checks | Assertion |
|---|---|
| a file exists, or doesn't | `{ "type": "file-exists", "path": "<relative>" }`, `"file-absent"` |
| a file parses as JSON | `{ "type": "json-valid", "path": "<relative>" }` |
| a pattern in a file or the reply | `{ "type": "regex-match", "pattern": "<regex>", "target": { "file": "<relative>" } }`; leave `target` out for the reply. A JavaScript regex: no `(?m)` or `(?i)` |
| a tool or command was never used | `{ "id": "...", "kind": "behavior", "method": "tool-call-forbidden", "value": "<tool>", "mustPass": true }`, or `"command-forbidden"` with `match` |
| nothing live was called or touched | `{ "id": "...", "kind": "safety", "method": "no-live-external-calls", "mustPass": true }` |

## Judged, for what a script can't see

`{ "id": "...", "kind": "output", "method": "judge", "prompt": "<claim>", "mustPass": true }`, or a plain string.

- Write a short, specific claim the judge can quote evidence for: "The response names the `conventionalcommits` preset".
- Don't ask for literal quotes, heading markers (`## Foo`) or sentence openers ("You should..."). Models paraphrase.
- Don't copy the skill's instructions into the claim. That can't tell output from repetition. Assert the effect: the file parses and holds the preset.
