# Idempotency and recovery after downtime

Read this file at step 4 for every write that a retry, a replay, or a rerun can repeat. Read it again at step 5 when an outage can outlast the flow's retry or retention window.

## Keys on both sides

| Master for the record | Salesforce stores | Remote system stores | Write operation |
|---|---|---|---|
| Salesforce | The remote ID in an External ID field, written back from the remote reply | The Salesforce record ID or a surrogate key | The remote system upserts on the Salesforce ID |
| Remote system | The remote ID in an External ID field | Its own ID | Salesforce upserts on the External ID |
| Remote system, but Salesforce creates the record | A unique ID sent in the call, and later the remote ID | The unique ID it received | The remote system calls back and stamps its own ID on the record |

## Idempotent writes by direction

| Direction | Mechanism | Make it idempotent with |
|---|---|---|
| Into Salesforce | REST, SOAP, or Bulk API 2.0 | Upsert on an External ID field. A REST upsert returns 201 for a create. An update returns 200 in API version 46.0 and later, and 204 before that. A 300 means duplicate keys. |
| Into Salesforce | Apex REST or Apex SOAP service | Look up the record by External ID before you create it. Then the remote caller can retry safely. |
| Into Salesforce | Platform event published by the remote system | Carry the remote message ID in an event field. The subscriber upserts on it or skips a seen ID. |
| Out of Salesforce | Apex callout or External Services | Send a unique message ID, such as the Salesforce record ID plus a version. The remote system upserts on it. |
| Out of Salesforce | Outbound message | The listener deduplicates on the notification ID. Each message carries only the latest field values, not the intermediate changes. |
| Out of Salesforce | Platform event or CDC | The subscriber upserts on the record ID and skips events older than the copy it holds |

## Request and Reply ordering

1. Make the callout first.
2. Check the reply. On failure, show the error and write nothing in Salesforce.
3. On success, write the result in DML. Store the remote ID from the reply.

Apex throws a `CalloutException` when a callout follows pending work in the same transaction. DML, an enqueued async job, scheduled Apex, and a sent email all count. When the record must be saved first, save it in one transaction. Then make the callout in a second transaction from the LWC or from a Queueable. Never give the user two buttons, one to save and one to sync, because users skip the second.

## Recovery after the remote system was down

Compare the outage with the window each mechanism gives you:

| Mechanism | Window | Beyond the window |
|---|---|---|
| Outbound message | `outbound-message-retry-window` | Messages are lost. Run the reconciliation job. |
| Platform event or CDC with an external subscriber | `event-retention-hours` | Events are gone. Resubscribe with `LATEST` and run the reconciliation job. |
| Apex callout with a custom retry | The custom cap, such as `queueable-finalizer-reenqueue-max` | Mark the record failed and let the scheduled retry pick it up |
| ETL or middleware | The tool's own queue | Restart the job. Failed rows rerun at once, or at the next run when data needs triage first. |
| Remote Call-In | The caller's own queue | The caller needs reliable messaging, such as middleware or a message queue. REST and SOAP don't provide it. |

### Reconciliation job

Build the job so that each run repairs whatever the last run missed:

1. Add a field on the Salesforce record that holds the remote ID. A blank field means the record isn't synced.
2. Select only records where that field is blank, or where `SystemModstamp` is after the last successful sync.
3. Upsert them into the remote system, keyed on the Salesforce record ID. Never use a plain insert.
4. Write the remote ID from each reply back to the record.
5. Leave failed records blank. The next run picks them up again.
6. Reconcile deletes. Steps 2 to 4 only find records that still exist, so a record deleted in Salesforce while the remote system was down stays in the remote copy. Ask Salesforce for the IDs deleted since the last successful sync, with the REST `sobjects/<Object>/deleted/?start=<time>&end=<time>` resource or SOAP `getDeleted()`. Delete or flag each one in the remote system, keyed on the Salesforce record ID. When the reply's `earliestDateAvailable` is after the last successful sync, that list is incomplete. Then extract every current record ID with a Bulk API 2.0 query and remove the remote records whose Salesforce ID isn't in it.

For a large backlog, read with a Bulk API 2.0 query. Send sizing and batch windows to `arc-sf-integration-scale`.

### A nightly ETL insert that creates duplicates

Keep the ETL tool and Batch Data Synchronization. Apply the reconciliation job: extract only records with a blank remote ID, switch the insert to an upsert keyed on the Salesforce ID, write the remote ID back, and reconcile deletes. Each run then repairs the records that failed while the remote system was offline.

## Sources

- Idempotent design and error handling per pattern: https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/integration_patterns_and_practices.pdf
- Deleted records over a time range: https://developer.salesforce.com/docs/platform/api-rest/guide/resources_getdeleted.html
- Upsert responses by API version: https://developer.salesforce.com/docs/platform/api-asynch/guide/bulk-api-2-0-upsert.html
- Callouts after DML, in the Apex Developer Guide: https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-callouts-timeouts.html
- Outbound message content and duplicates: https://developer.salesforce.com/docs/platform/api/guide/sforce-api-om-outboundmessaging-notifications.html
