# Design document

Read this at step 7. The document joins the sibling records. It doesn't repeat their reasoning in full. It links or quotes each record's decision lines.

## Template

```markdown
# <Integration name> design

## Summary
<Two or three sentences: the systems, the flows, and the main decisions.>

## Run
| Skill | Ran | Reason if skipped |
|---|---|---|
| arc-sf-integration-requirements | yes or no | <reason> |
| arc-sf-integration-pattern | yes | |
| arc-sf-integration-auth | yes or no | <reason> |
| arc-sf-integration-security | yes or no | <reason> |
| arc-sf-integration-scale | yes or no | <reason> |
| arc-sf-integration-error-handling | yes or no | <reason> |
| arc-sf-integration-monitoring | yes or no | <reason> |

Loop-backs: <none, or each one with its trigger and result>

## Flows
| Flow | Direction and trigger | Pattern | Mechanism | Auth | Volume | Error owner | Alert |
|---|---|---|---|---|---|---|---|
| 1 | <source to target, trigger> | <pattern> | <mechanism> | <flow or credential> | <figure> | <system> | <alert or none> |

## Decisions
### Requirements
<The requirements record's key lines.>
### Pattern
<The pattern record's decision lines, one per flow.>
### Auth
<One line per leg.>
### Security
<One line per control.>
### Scale
<One line per flow sized, and the load plan if any.>
### Error handling
<One line per flow: owner, retry, idempotency key, recovery.>
### Monitoring
<One line per alert or report.>

## Limits cited
| id | value | design figure | skill |
|---|---|---|---|

## Build list
| # | Component | Where it runs | Build skill | Needed by | Notes |
|---|---|---|---|---|---|

## Open questions
- <question>. Blocks <flow or build row>.
```

Leave out a Decisions subsection for a skill that was skipped. The Run table already gives the reason.

## Check

The document is complete when:

- The Run table lists all seven siblings, and every "no" has a reason from [routing.md](routing.md).
- Every flow in the Flows table has exactly one pattern and one mechanism.
- Every cell in the Flows table matches the decision record of the skill that owns it.
- Every limit in "Limits cited" has an `id` and a value from a sibling's `references/limits.md`.
- Every build row names one build skill, and no component appears twice.
- Every open question names what it blocks.
