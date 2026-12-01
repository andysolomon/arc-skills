# Alerts, reports, and transaction security policies

Read this file at step 4. Every alert names its trigger, its threshold, its recipient, and its channel. Every report names its query, its schedule, and where it appears.

## Pick the alert mechanism

| The alert fires on | Mechanism | Notes |
|---|---|---|
| One action by one user, for an event that supports policies | Transaction security policy with a notification action | Fires during the action. Supported events are in the Policy column of [delivery-modes.md](delivery-modes.md). |
| A count, rate, or latency across many requests, such as five failed callouts in ten minutes | Scheduled query on an Event Log Object, or on the hourly Event Log File when no Event Log Object exists | A scheduled Apex job or flow, or an external monitor, runs the query and sends the alert. Freshness is the mode's delay plus the schedule interval. |
| Any write call, or any event without policy support | Scheduled query, as above | Policies never see writes. `ApiEvent` covers queries only. |
| An event that must reach an external SIEM or pager within seconds | Streamed real-time event to a Pub/Sub API subscriber | The external tool owns thresholds and paging. |
| Usage approaching an allocation, such as `api-daily-requests` | Scheduled read of the REST API `limits` resource, or a daily `ApiTotalUsage` report | Pick an alert threshold below the allocation and record it as a working margin. |

## Transaction security policies

- Turn on Transaction Security Policies in Setup, or set `enableTransactionSecurityPolicies` in the `EventSettings` metadata type.
- Build the condition in Condition Builder when field comparisons are enough. Write an Apex class that implements `TxnSecurity.EventCondition` when the condition needs logic or a lookup.
- Actions depend on the event. They include block, multi-factor authentication, and end session, plus email and in-app notification to chosen users.
- A notification recipient must be an active user with Modify All Data and View Setup.
- `ApiEvent` policies send no email for `DeleteHard` operations. In-app notifications still work.
- A policy runs inside the user's transaction. If it doesn't finish within `txn-policy-metering-timeout`, Salesforce blocks the action unless `bypassMeteringBlock` is true. Keep monitoring conditions in Condition Builder, or keep Apex conditions free of queries where possible.
- This skill designs notify-only policies. A policy that blocks, challenges, or ends a session is threat response. Record its condition, and mark the action for `arc-sf-integration-security` to confirm.

## Reports

| Report | Source | Delivery |
|---|---|---|
| Daily failures and volumes per integration | Daily Event Log File for the flow's EventType, filtered on the integration user or External Client App | Load the CSV into the BI tool or SIEM on a schedule that reads files by `CreatedDate` |
| Investigation of the last two weeks | Event Log Objects, within `elo-query-window` | Ad hoc SOQL |
| Login and API query history beyond Event Log File retention | Stored real-time events | Batch Apex or Bulk API export to the reporting store |
| Event bus publishing and delivery | `PlatformEventUsageMetric` with Enhanced Usage Metrics | Scheduled query compared with the event allocations in `arc-sf-integration-pattern` |

## Worked scenarios

### Slow inbound REST writes

A remote system creates and updates Orders through REST API. The team wants to know about any write slower than 5 seconds.

- `ApiEvent` is wrong here because it records queries only, and its policy would never fire on a write.
- Query `RestApiEventLog` every 15 minutes for `RunTime > 5000` and `Method` in POST, PATCH, PUT, or DELETE, filtered on the integration user. Send the matches as an alert.
- Without Event Log Objects, read the hourly `RestApi` Event Log File and accept `elf-hourly-delay`.
- If the remote system also runs slow queries, add storage on `ApiEvent` and a notify-only policy on `ElapsedTime > 5000`.

### Bulk API 2.0 job failures

A nightly ETL loads Accounts through Bulk API 2.0. The team wants failed records per job and usage against daily allocations.

- Read the daily `BulkApi2` Event Log File. Report `JOB_ID`, `JOB_STATUS`, `RECORDS_PROCESSED`, and `RECORDS_FAILED` per `USER_ID` per day.
- `BulkApi2` has no Event Log Object. For a same-day alert, read the hourly file.
- `BulkApi2JobEvent` is a beta platform event for Bulk API 2.0 query jobs only. It reports nothing about ingest jobs like this load.
- Track usage against `bulk-v2-records-per-24h` and `bulk-batches-per-24h` from the `limits` resource. Bulk API 2.0 ingest jobs create batches, so they count toward the batch allocation.
- Per-record failure details stay in the job's failed results. `arc-sf-integration-error-handling` decides who reprocesses them.

### Salesforce Connect usage

Sales users work with external Orders through an OData 4.0 adapter. Department heads want actions, status, data size, objects used, time per request, and throughput.

- Report the `ExternalODataCallout` Event Log File. Use `ACTION`, `STATUS`, `BYTES`, `ENTITY`, `TOTAL_MS`, `THROUGHPUT`, `ROWS_FETCHED`, and `USER_ID`.
- Watch `RATE_LIMIT_USAGE_PERCENT` for adapter rate limits.

### Integration user signs in from an unexpected place

The integration user should log in only from the middleware's address range.

- Turn on `LoginEvent` storage and a notify-only policy where `UserId` is the integration user and `SourceIp` is outside the range.
- Turn on `CredentialStuffingEvent` and `SessionHijackingEvent` for threat detection.
- Keep the `Login` Event Log File for history. It is a no-cost type.
- Restricting the login IP range itself is hardening for `arc-sf-integration-security`.

## Sources

- TransactionSecurityPolicy object: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_transactionsecuritypolicy.htm
- EventSettings metadata, including bypassMeteringBlock: https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/meta_eventsettings.htm
- Real-Time Event Monitoring and transaction security: https://trailhead.salesforce.com/content/learn/modules/realtime-event-monitoring/get-to-know-realtime-events-and-transaction-security
- ApiEvent fields and SOQL rules: https://developer.salesforce.com/docs/platform/platform-events/guide/sforce-api-objects-apievent.html
- BulkApi2JobEvent (beta): https://developer.salesforce.com/docs/platform/platform-events/guide/sforce-api-objects-bulkapi2jobevent.html
