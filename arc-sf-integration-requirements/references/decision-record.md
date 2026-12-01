# Requirements record and build list

Read this file at step 8. Fill every section. Write "none" instead of deleting a section. One record covers the whole request.

## Template

```markdown
# Integration requirements: <program or landscape name>

Date: <YYYY-MM-DD> · Kind: <new integration | existing landscape | symptom audit> · Assumptions: <each answer assumed rather than given>

## Operating model
- Salesforce orgs: <number and purpose of each>
- Autonomy: <which business units decide their own integrations>
- Data owners: <entity and the team that owns it>

## Systems
| System | Runs on | System of record for | Exposes | Can call out | Middleware in the path |
|---|---|---|---|---|---|

Landscape type: <cloud to ground | ground to cloud | cloud to cloud, or a mix by flow>

## Flows
| # | Flow | Source | Target | Direction | Initiator and trigger | Response used | Existing mechanism | Pattern |
|---|---|---|---|---|---|---|---|---|
| 1 | <orders to ERP> | Salesforce | ERP | outbound | <agent submits order> | <yes> | <new> | pattern to decide |

## Functional requirements
| id | Flow | Requirement |
|---|---|---|
| FR-1 | 1 | <The ERP receives each order when the agent submits it> |

## Non-functional requirements
| Flow | Frequency | Volume | Latency | Resilience | Security and compliance | Retention | Scalability | Maintainability | Observability |
|---|---|---|---|---|---|---|---|---|---|

## Constraints
| id | Type | Constraint | Evidence | Rules out | Fallback |
|---|---|---|---|---|---|
| C-1 | System, remote | <ERP has no REST service> | <ERP team, date> | <External Services, Apex HTTP callout> | <Apex SOAP callout> |

## Remote system support
| System | Pattern and mechanism considered | Requirement | Met, not met, or unknown |
|---|---|---|---|

## Growth and regulation
- Growth factors: <factor and effect>
- Regulations: <regulation, data, flows, effect>
- Residency: <option chosen> because <why earlier options fail>
- Deletion and portability: <per flow that copies personal data>

## Pain points
| Symptom | Class | Direction and verb | Suspects | Ruled out, with reason | Check first | Fix owner |
|---|---|---|---|---|---|---|

## Limits relied on
| id (from limits.md) | value | this landscape's figure |
|---|---|---|

## Open questions
- <question>. Owner: <team>. Blocks <flow n | build row m>.

## Build list
| # | Item | Skill to run next | Input from this record |
|---|---|---|---|
```

## Build-list rows

Pick the row for each item the record raises. Most rows hand the record to a sibling decision skill.

| Item | Skill to run next |
|---|---|
| Choose the pattern and mechanism for each flow marked "pattern to decide", and for each existing flow that a constraint or retired mechanism forces to change | `arc-sf-integration-pattern` |
| Auth for every client and credential the flows need | `arc-sf-integration-auth` |
| Data classification of the fields that move, integration-user least privilege, encryption, and network limits | `arc-sf-integration-security` |
| Volume, latency, and growth figures that approach a limit, and large loads, purges, and extracts | `arc-sf-integration-scale` |
| Resilience targets, retry, replay, and recovery after an outage | `arc-sf-integration-error-handling` |
| Observability targets and alert thresholds | `arc-sf-integration-monitoring` |
| Org-wide default fixes | `platform-sharing-owd-configure` |
| Sharing rule fixes | `platform-sharing-rules-generate` |
| Object and permission fixes in permission sets | `platform-permission-set-generate`, or `arc-salesforce-engineering` in an SFDX project |
| Fixes to flows, Apex, or other metadata that cause a pain point | `arc-salesforce-engineering` |
| Portability policy for personal data | `platform-dsar-policy-manage` |

## Check

The record is complete when it passes these checks:

- Every system appears once, and every entity that moves names one system of record.
- Every flow has one source, one target, one direction, and one trigger.
- Every existing flow carries a pattern label. Every new flow reads "pattern to decide".
- Every flow has at least one functional requirement and a value or assumption for each non-functional dimension.
- No non-functional value reads only "real time", "fast", "secure", or "scalable".
- Every constraint names what it rules out and a fallback.
- Every platform figure cites an `id` from [limits.md](limits.md). The record quotes no limit from memory.
- Every retired mechanism found has a replacement row.
- No cell says "TBD". Unknowns go under Open questions with an owner.
- The build list names a skill for every item.
