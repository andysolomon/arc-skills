# Decision record and build list

Read this file at step 7. Fill every section. Write "none" instead of deleting a section. One record covers the whole request. Repeat the flow block for each flow.

```markdown
# Integration decision for Salesforce and <remote system>, <business purpose>

## Inputs
- Initiator: <Salesforce user action | record change | schedule | remote system>
- Timing: <caller waits for the result | acknowledgement is enough | scheduled>
- Volume: <records per run, runs per day, peak per hour>
- Data residence: <copy into Salesforce | stays remote>
- Remote interface: <REST with OpenAPI x.y | REST, no spec | SOAP with WSDL | OData x.y | Pub/Sub API client | none>
- Team: <declarative only | Apex available | remote-side developers available>
- Middleware: <name | none>
- Assumptions: <each answer you assumed rather than were told>

## Flow <n>: <short name>
- Pattern: <one of the seven> because <one sentence tied to the inputs>
- Mechanism: <one>
- Fit: <Best | Good | Poor because <constraint>>
- Runner-up and why not: <one line>
- Remote system must support: <each requirement>, marked <met | unknown, see open questions | not met, with the fallback>
- Limits checked, each as limit id, limit value, and this design's figure:
  - <limit-id>: <value> against <expected figure>, <OK | exceeded, with workaround and trade-off>
- Replaced outdated option: <for example, "outbound message on delete becomes CDC delete event"> or none

## Build list
| # | Component | Where | Build with | Notes |
|---|---|---|---|---|
| 1 | <External Credential and Named Credential for X> | Salesforce | integration-connectivity-generate, or alchemy-salesforce Salesforce.NamedCredential | Auth protocol from arc-sf-integration-auth |
| 2 | <component> | <Salesforce, remote, or middleware> | <skill or team> | <notes> |

## Hand-offs
- arc-sf-integration-auth: <which clients and credentials need an auth decision>
- arc-sf-integration-security: <regulated fields, integration users, network or encryption items noticed>
- arc-sf-integration-scale: <flows near a volume or concurrency limit, large loads>
- arc-sf-integration-error-handling: <flows that need retry, replay, or recovery design>
- arc-sf-integration-monitoring: <flows that need alerts or reports>

## Open questions
- <question>. Blocks <flow n | build row m>.
```

The record is complete when it passes these checks:

- Every flow names exactly one pattern and one mechanism.
- Every limit line cites an `id` from [limits.md](limits.md) with its value. The record quotes no platform limit from memory.
- Every build row names a build skill, the remote team, or `alchemy-salesforce` for a resource that it manages.
- No row says "TBD". Unknowns go under Open questions.
