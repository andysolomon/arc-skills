# Decision record and build list

Read this at step 7. Fill every section; write "none" rather than deleting a section. One record covers the whole request; repeat the flow block per flow.

```markdown
# Integration decision: <Salesforce> ↔ <remote system>, <business purpose>

## Inputs
- Initiator: <Salesforce user action | record change | schedule | remote system>
- Timing: <caller waits for the result | acknowledgement is enough | scheduled>
- Volume: <records per run, runs per day, peak per hour>
- Data residence: <copy into Salesforce | stays remote>
- Remote interface: <REST + OpenAPI x.y | REST, no spec | SOAP/WSDL | OData x.y | Pub/Sub client | none>
- Team: <declarative only | Apex available | remote-side developers available>; middleware: <name | none>
- Assumptions: <each answer you assumed rather than were told>

## Flow <n>: <short name>
- Pattern: <one of the seven> because <one sentence tied to the inputs>
- Mechanism: <one> (fit: Best | Good | Poor because <constraint>)
- Runner-up and why not: <one line>
- Remote system must support: <each requirement> - <met | unknown (see open questions) | not met (fallback: ...)>
- Limits checked (id: limit value vs this design's figure):
  - <limit-id>: <value> vs <expected figure> - <OK | exceeded: workaround and trade-off>
- Replaced outdated option: <e.g. "outbound message on delete -> CDC delete event"> or none

## Build list
| # | Component | Where | Build with | Notes |
|---|---|---|---|---|
| 1 | <External Credential + Named Credential for X> | Salesforce | integration-connectivity-generate (or alchemy-salesforce Salesforce.NamedCredential) | auth protocol from arc-sf-integration-auth |
| 2 | <component> | Salesforce / remote / middleware | <skill or team> | <notes> |

## Hand-offs
- arc-sf-integration-auth: <which clients and credentials need an auth decision>
- Later decisions: <security | scale | error-handling | monitoring items noticed but not decided here>

## Open questions
- <question> - blocks <flow n / build row m>
```

Completion check for the record:

- Every flow names exactly one pattern and one mechanism.
- Every limit line cites an `id` from [limits.md](limits.md) with its value; no platform limit is quoted from memory.
- Every build row names a build skill, `alchemy-salesforce` (only for the resources it manages), or the remote team.
- No row says "TBD"; unknowns live under Open questions.
