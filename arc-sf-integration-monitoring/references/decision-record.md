# Decision record and build list

Read this file at step 7. Fill every section. Write "none" instead of deleting a section. One record covers the whole request, with one row per monitoring need from step 1.

## Template

```markdown
# Monitoring decision for <integration name>

Org: <My Domain host> · Date: <YYYY-MM-DD>
License: <Shield | Event Monitoring add-on | none, so no-cost Event Log File types only>
Identity to filter on: <integration user Id>, <External Client App Id>
Assumptions: <each answer assumed rather than given in step 1>

## Needs

| # | Need | Component | Event type and fields | Mode | Freshness and retention ids | Alert or report | Recipient and channel |
|---|---|---|---|---|---|---|---|
| 1 | <Slow REST writes over 5 s> | <inbound REST API> | <RestApiEventLog: Method, RunTime, StatusCode, UserIdentifier> | <Event Log Object> | <elo-history, elo-query-window> | <query every 15 minutes, RunTime > 5000 and Method in POST, PATCH, PUT, DELETE> | <integration team, email> |

Rejected options, one line each:
- <need 1>: <ApiEvent policy, because ApiEvent records queries only>

## Settings to change

| Setting | Value | Where |
|---|---|---|
| <Event Manager storage for ApiEvent> | <on> | <RealTimeEventSettings> |

## Policies

| Policy | Event | Condition | Action | Confirmed by security |
|---|---|---|---|---|
| <Integration user outside range> | <LoginEvent> | <UserId = X and SourceIp outside range> | <notify in app> | <not needed, notify only> |

## Limits relied on

| id (from limits.md) | value | this design |
|---|---|---|

## Hand-offs

- arc-sf-integration-security: <block, MFA, or end-session actions to confirm, and IP or session hardening raised here> or none
- arc-sf-integration-error-handling: <business failures that need an error log first> or none
- arc-sf-integration-auth: <client app for an external log reader or Pub/Sub API subscriber> or none

## Build list

| # | Component | Skill to run next | Optional IaC |
|---|---|---|---|

## Open questions

- <question>. Blocks <need n | build row m>.
```

## Build-list rows

Pick the row for each component the record names.

| Component | Skill to run next | Optional IaC (`alchemy-salesforce`) |
|---|---|---|
| Event Monitoring Settings: log generation, retention days, Lightning Logger events, and the transaction security switch, as `EventSettings` metadata | `arc-salesforce-engineering` | none |
| Event Manager storage and streaming per event, as `RealTimeEventSettings` metadata | `arc-salesforce-engineering` | none |
| Transaction security policy as `TransactionSecurityPolicy` metadata, with its Apex condition class when Condition Builder isn't enough | `arc-salesforce-engineering` | none |
| Permission set with View Event Log Files, View Event Log Object Data, View Real-Time Event Monitoring Data, and API Enabled for the monitoring user | `platform-permission-set-generate` | `Salesforce.PermissionSetAssignment` |
| SOQL on `EventLogFile`, Event Log Objects, stored events, or `PlatformEventUsageMetric` | `platform-soql-query` | none |
| Scheduled Apex job or scheduled flow that runs the query and sends the alert | `arc-salesforce-engineering` | none |
| Custom platform event channel that groups monitoring streams | `arc-salesforce-engineering` | none |
| `lightning/logger` calls in a Lightning web component | `arc-salesforce-engineering` | none |
| Platform Tracing switch, `enablePlatformTracing` | `platform-tracing-configure` | none |
| External Client App for an external log reader or Pub/Sub API subscriber | `arc-sf-integration-auth`, then `integration-connectivity-connected-app-configure` | `Salesforce.ExternalClientApp` |
| Log exporter, SIEM, or BI load | The remote team | none |
| Root cause of one failing Apex transaction from a debug log | `platform-apex-logs-debug` | none |

Name `alchemy-salesforce` only for the resources in its column, and only as an alternative to the metadata path.

## Check

The record is complete when it passes these checks:

- Every need from step 1 has one row with one event type, one mode, and one alert or report.
- No need for write latency or write errors uses `ApiEvent`.
- Every mode is allowed for its event by the matrix in [delivery-modes.md](delivery-modes.md).
- Every delay, retention period, and limit cites an `id` from [limits.md](limits.md), or says "check current docs".
- Every policy action other than notify is listed under hand-offs to `arc-sf-integration-security`.
- Every streaming subscriber uses Pub/Sub API.
- Every build row names a skill, the remote team, or an `alchemy-salesforce` resource.
