# When a limit or constraint is hit

Read this file at step 5 if a figure in the design exceeds a value in [limits.md](limits.md). Read it at step 4 if a constraint rules out the first choice, such as no developers, no endpoint on the remote system, or no middleware. Each row switches to another option. Record the trade-off you accept in the decision record.

## Salesforce limits

| Hit | Switch to | Trade-off you accept |
|---|---|---|
| A remote call can take longer than `apex-callout-timeout-max` | Make the flow Fire and Forget. The remote system acknowledges at once and reports the result later through a platform event or a call-in. Or ask the remote team to split the work into smaller calls. | The user no longer sees the result on the same screen. The remote system needs a redesign. |
| Several slow callouts add up past `apex-callout-cumulative-timeout` | Move them to a Queueable chain with one callout per job, or to middleware that fans out | The result arrives asynchronously |
| A user-facing callout is slow and many users click at once | Use a Continuation from the LWC's Apex. Callout time already doesn't count toward `long-running-sync-requests`, but the user still waits. | `continuation-parallel-callouts` and `continuation-response-size` apply |
| A synchronous response is larger than `apex-callout-response-size-sync` | First, ask the remote system for a filtered or paged endpoint. If it can't provide one, make the callout async, which raises the cap to `apex-callout-response-size-async`. Then push the part the user needs to the LWC with a platform event. | The user gets the result in near real time instead of real time. The event payload is capped at `platform-event-message-size`. |
| More than `apex-callouts-per-transaction` callouts in one transaction | Use Batch Apex or chained Queueables, because limits reset in each transaction. Or ask for one bulk endpoint on the remote system. | Processing becomes asynchronous and has more components |
| A callout is needed after DML in the same transaction | Call out first, then write. Or publish an event or enqueue a Queueable, and call out from there. | The work spans two transactions, so design the failure path between them |
| More than 2,000 records per run through REST or SOAP (`bulk-api-threshold-records`), or more than `soap-records-per-call` or `rest-sobject-collections-records` records per request | Bulk API 2.0 ingest job | Processing is asynchronous. The client polls for job status and downloads failed rows. |
| Many small related writes per business transaction | REST Composite (`rest-composite-subrequests`) or Composite Graph (`rest-composite-graph-nodes`) with all-or-none | The writes count as one call against `api-daily-requests` instead of many. The whole request shares one `api-request-timeout`. |
| Inbound traffic would exhaust `api-daily-requests` | Batch on a schedule with Bulk API 2.0, use Composite, have the client cache, or buy add-on API calls. At the limit, the client queues and defers requests instead of failing them. | Staler data or added cost |
| External subscribers would exceed `event-delivery-per-24h` | Put one middleware subscriber in front and fan out from there, filter with a custom channel, or buy the add-on | An extra hop |
| More than `cdc-selected-entities` objects need change events | Buy the CDC add-on, or use custom platform events published from flows on the extra objects | Cost, or hand-built payloads |
| A subscriber was offline longer than `event-retention-hours` | Resync from a Bulk API 2.0 query by `SystemModstamp`, reconcile deletes from the `deleted` resource or the current ID set, then resume the stream from the latest replay ID | You build a full reconciliation job |
| An outbound message listener is down longer than `outbound-message-retry-window` | A platform event with a Pub/Sub API subscriber that uses replay, or a reconciliation job | The remote system must run a Pub/Sub API client |

## Capability gaps and constraints

| Constraint | Rules out | Use instead |
|---|---|---|
| The remote system has no OpenAPI spec | External Services | Apex HTTP callout. Or write the spec yourself if the API is small and stable. |
| The remote system speaks only SOAP | External Services, Apex HTTP callout | Apex SOAP callout from WSDL2Apex classes. If a field push is enough, an outbound message. |
| The WSDL uses RPC/encoded, several bindings, or imports external schemas | WSDL2Apex | Flatten the WSDL, or hand-build the SOAP envelope in an Apex HTTP callout |
| The remote system can't expose any endpoint | Every callout and outbound message | The remote system subscribes to CDC or a platform event over Pub/Sub API |
| The remote system can't call out and can't subscribe | Remote Call-In, Publish/Subscribe | Salesforce polls the remote API from scheduled Apex or a schedule-triggered flow. For a shorter interval, stagger several schedules. |
| The remote system can't make SOAP calls | SOAP API, Apex SOAP web service | REST API, or an Apex REST service if it must transform the payload |
| No developers on the Salesforce side | Apex callouts, Apex services, custom adapters | External Services in a Flow, platform events from Flow, an outbound message from a record-triggered flow, or Salesforce Connect with OData |
| Deletes must reach the remote system | Outbound message, which fires only on create and update | CDC delete and undelete events, or a platform event published from a delete-triggered flow or trigger |
| No ETL or middleware for a bulk load | ETL replication | Remote Call-In with Bulk API 2.0 from a script. For one-off loads above `data-import-wizard-records`, Data Loader. |
| Users must see only some external records | Salesforce Connect with no record filter | Restriction rules on OData 2.0, OData 4.0, or cross-org external objects. Sharing rules and org-wide defaults don't apply to external objects. Custom adapter objects don't support restriction rules, so for those use an LWC with an Apex callout that filters per user. |
