# Mechanism by volume, latency, and concurrency

Read this file at steps 2 and 3. `arc-sf-integration-pattern` picks the pattern and a first mechanism. This file checks that mechanism against the flow's figures and names the switch when a figure doesn't fit. Every limit is cited by its `id` in [limits.md](limits.md).

## Figures to compute per flow

| Figure | How to compute it | Compare with |
|---|---|---|
| Records per run | Records the flow moves in one execution, at peak | `bulk-api-threshold-records`, `soap-records-per-call`, `rest-sobject-collections-records` |
| Requests per day | Records per day divided by records per request, plus queries, polls, and retries | `api-daily-requests` |
| Callouts per transaction | Callouts that one Apex transaction makes, including loops over records | `apex-callouts-per-transaction` |
| Remote response time | Typical and worst-case time for one remote call | `apex-callout-timeout-max`, `apex-callout-cumulative-timeout`, `continuation-timeout-max` |
| Payload size | Request and response bytes per call, or bytes per event message. Count long text areas and every field the payload carries. | `apex-callout-response-size-sync`, `apex-callout-response-size-async`, `continuation-response-size`, `platform-event-message-size` |
| Concurrent slow transactions | Users who run the same synchronous action at the same moment, multiplied by the share of runs that take over 5 seconds of Apex time | `long-running-sync-requests` |
| Concurrent slow inbound calls | Inbound API calls that run 20 seconds or longer at the same moment | `api-concurrent-long-requests` |
| Events published per hour | Peak hourly publishes from every publisher of the event | `platform-event-publish-per-hour` |
| Events delivered per day | Events per day multiplied by the number of API subscribers. Count each `lightning/empApi` user as a subscriber. Apex triggers and flows don't count. | `event-delivery-per-24h` |
| Records loaded or extracted per day | Bulk ingest records and query result size per rolling 24 hours | `bulk-v2-records-per-24h`, `bulk-v2-query-jobs-per-24h`, `bulk-v2-query-results-per-24h` |

## Selector by profile

Find the row that matches the flow's figures. If the pattern skill's mechanism is in that row, keep it. If not, switch and record the reason.

| Profile | Mechanism | Fits while | Switch when |
|---|---|---|---|
| One record, a user waits, the remote system answers in a few seconds | Synchronous Apex callout or External Services action | The response stays under `apex-callout-response-size-sync`. The call stays under `apex-callout-timeout-max`. Apex time other than the callout stays under 5 seconds. | Many users wait on a slow remote system at the same time. Use a Continuation. |
| One record, a user waits, the remote system can take many seconds | Continuation from the LWC's Apex controller | At most `continuation-parallel-callouts` parallel and `continuation-chained-callouts` chained callouts. The response stays under `continuation-response-size`. The call finishes inside `continuation-timeout-max`. | The remote work can exceed `continuation-timeout-max`. Make the flow Fire and Forget, and report the result back. |
| Nobody waits, one record at a time, a moderate rate | Platform event from a record-triggered flow, or an outbound message | The message stays under `platform-event-message-size`. Publishes stay under `platform-event-publish-per-hour`. Deliveries stay under `event-delivery-per-24h`. | The payload is wide. Send the record ID and the changed fields, and let the subscriber read the rest. |
| Record changes reach an external store in near real time | Change Data Capture with a Pub/Sub API subscriber | Objects stay within `cdc-selected-entities`. Deliveries stay within `event-delivery-per-24h`. | The subscriber can stay offline longer than `event-retention-hours`. Add a resync from a Bulk API 2.0 query. |
| Inbound writes of up to a few thousand records per run | REST sObject Collections or Composite | Each request carries at most `rest-sobject-collections-records` records. Each run stays under `bulk-api-threshold-records`. | A run passes `bulk-api-threshold-records`. Use Bulk API 2.0. |
| Inbound or outbound runs above 2,000 records, initial loads, nightly syncs | Bulk API 2.0 ingest job or query job | Records stay under `bulk-v2-records-per-24h`. Each upload stays under `bulk-v2-upload-size`. Ingest batches stay under `bulk-batches-per-24h`. | The data must be current within minutes. Add CDC for the deltas and keep Bulk API 2.0 for the initial load. |
| Users need live access to a large remote data set without a copy | Salesforce Connect | The OData 2.0 and 4.0 adapters have an hourly callout cap, so check current docs for its value. Cross-org adapter callouts count against the publisher org's `api-daily-requests`. The publisher org is the one that holds the data. | The data must live in Salesforce for sharing, automation, offline use, or full reporting. Use Batch Data Synchronization with Bulk API 2.0. |
| Processing inside Salesforce after a load, or across millions of records | Batch Apex | The query returns at most `batch-apex-querylocator-records`. At most `batch-apex-concurrent-jobs` jobs run at once, and the flex queue holds `apex-flex-queue-holding`. | The work needs fresh data per record as it changes. Use a platform-event-triggered flow or trigger instead. |

## Switch rules

Apply a switch when a figure crosses the limit in the first column. A switch that changes the pattern goes back to `arc-sf-integration-pattern` as a hand-off. Moving Request and Reply to Fire and Forget is a pattern change.

| Figure crosses | Switch to | Trade-off |
|---|---|---|
| More than `bulk-api-threshold-records` records per run through REST or SOAP | Bulk API 2.0 ingest job, keyed on an External ID | Processing is asynchronous. The client polls for status and downloads failed and unprocessed rows. |
| Requests per day above about 70% of `api-daily-requests` | Bulk API 2.0 on a schedule, Composite, client caching, or add-on API calls. At the limit, the client queues requests and retries later instead of failing them. | Staler data or added cost. The 70% margin is a working figure, not a Salesforce number. |
| A user-facing callout often takes several seconds and many users click at once | Continuation | Lower caps on response size and parallel callouts. The user still waits. |
| Remote work can exceed `continuation-timeout-max` or `apex-callout-timeout-max` | Fire and Forget. The remote system acknowledges at once and reports back through a platform event or a call-in. | The user no longer sees the result on the same screen. |
| A synchronous response exceeds `apex-callout-response-size-sync` | A filtered or paged remote endpoint. If none exists, an async callout under `apex-callout-response-size-async` that pushes the result to the page with a platform event. | Near real time instead of real time. The event is capped at `platform-event-message-size`. |
| An event payload approaches `platform-event-message-size` | Publish the record ID and the changed fields. The subscriber calls back for the rest. | One more call per event, which counts against `api-daily-requests`. |
| Peak publishes exceed `platform-event-publish-per-hour` | Batch several changes into one event, or buy the add-on | Coarser events or added cost |
| Deliveries exceed `event-delivery-per-24h` | One middleware subscriber that fans out, a filtered custom channel, or the add-on | An extra hop |
| A copy of the remote data would be too large to store or load | Salesforce Connect | Limited reporting. Sharing rules don't apply to external objects. |
| A nightly full extract grows past what the batch window allows | CDC for the deltas, plus a Bulk API 2.0 query by `SystemModstamp` for resync | The remote side runs a Pub/Sub API subscriber |

## Corrections to older material

- **Bulk API 1.0 figures.** The 10,000 records per batch (`bulk-v1-records-per-batch`), manual PK chunking (`bulk-v1-pk-chunk-size`), 15 result files, and serial mode belong to Bulk API 1.0. Bulk API 2.0 creates batches itself, chunks query jobs itself, and runs ingest jobs only in parallel. Its `concurrencyMode` field is reserved. Bulk API 2.0 limits records per 24 hours and upload size.
- **The 200-record cap.** It applies per SOAP call and per REST sObject Collections request, not to the REST API as a whole.
- **REST query paging.** A REST query returns up to `rest-query-batch-size` records per response. The client follows `nextRecordsUrl` for the rest.
- **Batch windows.** Run bulk jobs outside business hours when users edit the same records. Split a large job by record type or another filter so that each part finishes inside the window.
