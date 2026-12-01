# Retry

Read this file at step 3. First take the built-in retry for the mechanism. Then classify the errors the flow can return. Add a custom retry only for transient errors that the built-in retry doesn't cover. Caps and windows are in [limits.md](limits.md).

## Built-in retry by mechanism

| Mechanism | What Salesforce retries | Cap | What you still build |
|---|---|---|---|
| Outbound message | Delivery until the listener acknowledges. The wait between attempts grows exponentially up to `outbound-message-max-retry-interval`. Messages can arrive more than once and out of order. | `outbound-message-retry-window`. Treat an older message as lost. | A listener that deduplicates on the notification ID. A reconciliation job for outages longer than the window. |
| Bulk API 2.0 ingest job | Internal batches that don't finish within `bulk-v2-batch-processing-time` | `bulk-v2-batch-retries`, then the whole job moves to `Failed` | A client that reads failed and unprocessed rows and submits them in a new job |
| Bulk API 2.0 query job | Internal retries | `bulk-v2-query-retries`, then the job fails. Add filter criteria and resubmit. On a timeout, remove `ORDER BY` first. | Nothing else |
| Platform event Apex trigger | Nothing by default. The trigger asks for a resend by throwing `EventBus.RetryableException`. | `platform-event-trigger-max-retries`, then the subscription enters the error state | The retry condition and a cap below the limit |
| Platform event or CDC, external subscriber | Nothing. The subscriber resubscribes from its stored replay ID. | `event-retention-hours` | See [replay-and-gaps.md](replay-and-gaps.md) |
| Apex callout | Nothing | None | A custom retry from the next table |
| External Services action | Nothing | None | A fault path and, if needed, a retry flow |
| REST or SOAP call-in | Nothing | None | Retry in the remote caller or its middleware |

## Classify the error first

Retry a transient error with backoff. Fix a permanent error, then resubmit it. Escalate both when they run past the cap.

### REST API and Apex REST call-in

| Response | Meaning | Action |
|---|---|---|
| 400 | The JSON or XML body has an error | Permanent. Fix the payload. |
| 401 | The session or OAuth token expired or is invalid | Get a new token once, then retry. A repeat 401 is permanent. |
| 403 with `REQUEST_LIMIT_EXCEEDED` | The org used its `api-daily-requests` allocation | Transient. Queue the work and retry as the rolling 24-hour window frees calls. Send the volume question to `arc-sf-integration-scale`. |
| 403, other codes | The integration user lacks permission | Permanent. Send to `arc-sf-integration-security`. |
| 404 | The resource doesn't exist, or sharing hides it | Permanent |
| 300 on upsert | The External ID matches more than one record | Permanent. Fix the duplicate keys. |
| 409, 412 | The request conflicts with the resource's current state, or a precondition failed | Re-read the record, then decide |
| 500 | Error inside the platform | Retry a few times, then escalate to Salesforce Support |
| 502, 503 | Edge can't reach the instance, or the server is down or overloaded | Transient. Retry with backoff. |
| Per-record error in a 200 response from sObject Collections with `allOrNone` false | Some records failed | Resubmit only the failed records after you fix them |

A row-lock error such as `UNABLE_TO_LOCK_ROW` is transient. Retry it after a short random delay.

### SOAP API and Apex SOAP call-in

- A SOAP fault carries an `ExceptionCode` for the whole call, such as a malformed message or failed authentication. Fix the cause before you retry.
- A per-record `Error` carries `statusCode`, `message`, and `fields`. Resubmit only the failed records.
- `INVALID_SESSION_ID` means the session ended. Get a new OAuth token and retry once. `arc-sf-integration-auth` replaces any client that still uses SOAP `login()`.

### Bulk API 2.0

- Read failed rows from `/services/data/vXX.X/jobs/ingest/<jobId>/failedResults/`. Each row has `sf__Id` and `sf__Error`.
- Read rows that never ran from `/services/data/vXX.X/jobs/ingest/<jobId>/unprocessedrecords/`.
- Fix the data errors. Submit the fixed rows and the unprocessed rows in a new ingest job.
- A job that exceeds `bulk-v2-records-per-24h` stops processing and fails. Resume in a new job after the window frees.
- Batch-splitting advice belongs to Bulk API 1.0. Bulk API 2.0 creates the batches for you.

### Apex callout

- A `CalloutException` for a timeout or a refused connection is transient. Check the timeout against `apex-callout-timeout-default`, `apex-callout-timeout-max`, and `apex-callout-cumulative-timeout`.
- A `CalloutException` that says uncommitted work is pending is a design error. Move the callout before the DML.
- Read `HttpResponse.getStatusCode()`. Treat 4xx as permanent and 5xx as transient, unless the remote API documents otherwise.

## Custom retry options in Salesforce

| Need | Option | Notes |
|---|---|---|
| Retry a failed async callout automatically | Queueable with a transaction finalizer (`System.Finalizer`) that re-enqueues the job | Capped at `queueable-finalizer-reenqueue-max` consecutive failures. The finalizer runs in its own transaction, so it can log the failure. |
| Let a person retry | A status field on the record and a **Retry** button in an LWC or a screen flow | Fits Fire and Forget where a person owns the record |
| Retry a platform event trigger after a transient condition | Throw `EventBus.RetryableException`, and check `EventBus.TriggerContext.currentContext().retries` | DML from the failed attempt rolls back. All events in the batch are resent in replay ID order. |
| Resume a platform event trigger after a limit exception | Call `EventBus.TriggerContext.currentContext().setResumeCheckpoint(replayId)` after each processed event | DML before the exception commits. Processing resumes after the checkpoint. |
| Catch a batch Apex failure | Implement `Database.RaisesPlatformEvents` and subscribe to `BatchApexErrorEvent` | The event carries the job scope, the exception type, and the stack trace. A trigger on it can log or re-run the failed scope. |
| Retry on a schedule | Scheduled Apex or a schedule-triggered flow that picks up records marked failed | Fits recovery after downtime. See [idempotency-and-recovery.md](idempotency-and-recovery.md). |

Use exponential backoff with a random delay for every custom retry. Stop at a fixed cap and escalate through [escalation.md](escalation.md).

## Sources

- Outbound message delivery, in the SOAP API Developer Guide: https://developer.salesforce.com/docs/platform/api/guide/sforce-api-om-outboundmessaging-notifications.html
- REST API status codes and error responses: https://developer.salesforce.com/docs/platform/api-rest/guide/errorcodes.html
- Bulk API 2.0 ingest, failed results, and unprocessed records: https://developer.salesforce.com/docs/platform/api-asynch/guide/bulk-api-2-0-ingest.html
- Bulk API 2.0 batch retries and query retries: https://developer.salesforce.com/docs/platform/api-asynch/guide/datafiles-understanding-bulk2-ingest.html and https://developer.salesforce.com/docs/platform/salesforce-app-limits-cheatsheet/guide/salesforce-app-limits-platform-bulkapi.html
- Platform event trigger retries and checkpoints: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-subscribe-apex-refire.html and https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-subscribe-compare-checkpoint-retryable.html
- Transaction finalizers and `BatchApexErrorEvent`, in the Apex Developer Guide: https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-transaction-finalizers.html
- Callout timeouts and pending work before a callout: https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-callouts-timeouts.html
