# When a limit or constraint is hit

Read this at step 5 when the design's expected figure exceeds a value in [limits.md](limits.md), or when a constraint (no developers, no endpoint on the remote side, no middleware) rules the first choice out. Each row is a switch to another option; record the trade-off you accept in the decision record.

## Salesforce limits

| Hit | Switch to | Trade-off you accept |
|---|---|---|
| Remote call can take longer than `apex-callout-timeout-max` | Make it Fire and Forget: the remote side acknowledges at once and reports the result later (platform event or call-in); or ask the remote team to split the work per call | User no longer sees the result in the same screen; remote redesign |
| Several slow callouts add up past `apex-callout-cumulative-timeout` | Move them to a Queueable chain, one callout per job, or to middleware that fans out | Result arrives asynchronously |
| User-facing callout is slow and many users click at once | Continuation from the LWC's Apex (callout time is already excluded from `long-running-sync-requests`, but the user still waits) | `continuation-parallel-callouts` and `continuation-response-size` apply |
| Synchronous response larger than `apex-callout-response-size-sync` | Ask the remote side for a filtered or paged endpoint first; failing that, make the callout async (`apex-callout-response-size-async`) and push the slice the user needs to the LWC with a platform event | Near-real-time instead of real-time; the event payload is capped at `platform-event-message-size` |
| More than `apex-callouts-per-transaction` per transaction | Batch Apex or chained Queueables (limits reset per transaction), or one bulk endpoint on the remote side | Asynchronous; more moving parts |
| Callout needed after DML in the same transaction | Call out first, then write; or publish an event / enqueue a Queueable and call out there | Two transactions: design the failure path between them |
| More than 2,000 records per run through REST or SOAP (`bulk-api-threshold-records`), or more than `soap-records-per-call` / `rest-sobject-collections-records` per request | Bulk API 2.0 ingest job | Processing is asynchronous; the client polls for job status and downloads failed rows |
| Many small related writes per business transaction | REST Composite (`rest-composite-subrequests`) or Composite Graph (`rest-composite-graph-nodes`) with all-or-none | One call against `api-daily-requests` instead of many; the whole request shares `api-request-timeout` |
| Inbound traffic would exhaust `api-daily-requests` | Batch on a schedule (Bulk API 2.0), use Composite, have the client cache, or buy add-on API calls; at the limit, queue and defer rather than fail | Freshness or cost |
| External subscribers would exceed `event-delivery-per-24h` | Put one middleware subscriber in front and fan out from there; filter with a custom channel; buy the add-on | Extra hop |
| More than `cdc-selected-entities` objects need change events | Buy the CDC add-on, or use custom platform events published from flows on the extra objects | Cost, or hand-built payloads |
| Subscriber was offline longer than `event-retention-hours` | Resync from a Bulk API 2.0 query by `SystemModstamp`, then resume the stream from the latest replay ID | A full reconciliation job to build |
| Outbound message listener down longer than `outbound-message-retry-window` | Platform event + Pub/Sub API subscriber with replay, or a reconciliation job | Remote side must run a Pub/Sub API client |

## Capability gaps and constraints

| Constraint | Rules out | Use instead |
|---|---|---|
| Remote has no OpenAPI spec | External Services | Apex HTTP callout; or write the spec yourself if the API is small and stable |
| Remote speaks SOAP only | External Services, Apex HTTP callout | Apex SOAP callout from WSDL2Apex classes; outbound message if a field push is enough |
| WSDL uses RPC/encoded, several bindings, or imports external schemas | WSDL2Apex | Flatten the WSDL; or hand-build the SOAP envelope in an Apex HTTP callout |
| Remote can't expose any endpoint | Every callout and outbound message | Remote subscribes: CDC or platform event over Pub/Sub API |
| Remote can't call out and can't subscribe | Remote Call-In, Pub/Sub | Salesforce polls: scheduled Apex or a schedule-triggered flow calling the remote API; stagger several schedules for a shorter interval |
| Remote can't make SOAP calls | SOAP API, Apex SOAP web service | REST API, or an Apex REST service when it must transform the payload |
| No developers on the Salesforce side | Apex callouts, Apex services, custom adapters | External Services in a Flow, platform events from Flow, outbound message from a record-triggered flow, Salesforce Connect with OData |
| Deletes must reach the remote system | Outbound message (create and update only) | CDC (delete and undelete events), or a platform event published from a delete-triggered flow or trigger |
| No ETL or middleware for a bulk load | ETL replication | Remote Call-In with Bulk API 2.0 from a script; Data Loader for one-off loads above `data-import-wizard-records` |
| Users must see only some external records | Salesforce Connect with no record filter | Restriction rules on OData 2.0, OData 4.0 or cross-org external objects (no sharing rules or org-wide defaults); custom adapter objects don't support them, so there use an LWC with an Apex callout that filters per user |
