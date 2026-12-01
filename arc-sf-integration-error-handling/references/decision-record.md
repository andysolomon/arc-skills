# Decision record and build list

Read this file at step 7. Fill every section. Write "none" instead of deleting a section. One record covers the whole request. Repeat the flow block for each flow.

```markdown
# Error handling decision for Salesforce and <remote system>, <business purpose>

## Inputs
- Pattern decision: <link to the arc-sf-integration-pattern record | stated by the user | assumed>
- User waiting: <yes, on screen | no, background>
- Quality of service: <every message must arrive within <time> | best effort>
- Longest downtime: Salesforce side <time>, remote side <time>
- Master and keys: <master system>, Salesforce stores <remote ID field>, remote stores <Salesforce ID or surrogate key>
- Middleware or queue: <name | none>
- Assumptions: <each answer you assumed rather than were told>

## Flow <n>: <short name>, <pattern> through <mechanism>

| Failure point | Owner | Detection | Retry | Idempotency key and operation | Escalation |
|---|---|---|---|---|---|
| <initial call> | <Salesforce Apex> | <CalloutException, HTTP status> | <custom, Queueable finalizer, cap queueable-finalizer-reenqueue-max, exponential backoff, transient errors only> | <Salesforce record ID, remote upsert> | <log object, notify integration owner queue> |

- Errors not retried: <validation, permission, duplicate key, each with its fix path>
- Recovery window relied on: <limit id and value>
- Downtime survived: <time>. Reconciliation job: <description | none needed because <reason>>
- Replaced outdated option: <for example, "CometD replay becomes a Pub/Sub API subscriber"> or none

## Limits relied on
| id (from limits.md) | value | this design's figure |
|---|---|---|

## Build list
| # | Component | Where | Build with | Notes |
|---|---|---|---|---|
| 1 | <remote ID External ID field, sync status field> | Salesforce | arc-salesforce-engineering | <used by the reconciliation job> |
| 2 | <log object, log platform event with Publish Immediately, and its trigger> | Salesforce | integration-connectivity-generate for the event, arc-salesforce-engineering for the object and trigger | <survives rollback> |
| 3 | <Queueable with finalizer, fault paths, LWC error handling> | Salesforce | arc-salesforce-engineering | |
| 4 | <CDC channel and enrichment> | Salesforce | integration-eventing-cdc-configure | |
| 5 | <managed event subscription> | Salesforce | integration-eventing-subscription-configure | Beta, check current docs |
| 6 | <subscriber replay store, gap handling, idempotent upsert> | Remote or middleware | <remote team> | |

## Hand-offs
- arc-sf-integration-pattern: <a failure that needs a different pattern or mechanism>
- arc-sf-integration-scale: <volume, batch windows, or API allocation pressure found here>
- arc-sf-integration-monitoring: <alerts and dashboards for the log object, delivery status, and subscription state>
- arc-sf-integration-auth: <401 or session-expiry causes that need a different OAuth flow>
- arc-sf-integration-security: <403 permission gaps on the integration user>

## Open questions
- <question>. Blocks <flow n | build row m>.
```

The record is complete when it passes these checks:

- Every failure point names exactly one owner.
- Every retry names its cap by limit `id` or by a custom number, and lists the errors it doesn't retry.
- Every write that can repeat names its key and its operation. No retried write uses a plain insert.
- Every flow names its recovery window and either a reconciliation job or the reason it needs none.
- Every failure point names where the error lands and who is told when retries run out.
- Every build row names a build skill, the remote team, or `alchemy-salesforce` for a resource that it manages. No row says "TBD".
