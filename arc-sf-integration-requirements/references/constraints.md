# Constraints and fallbacks

Read this file at step 5. A constraint is a limit or a missing capability that rules an option out. Record each constraint with the options it removes and the fallback that stays open. `arc-sf-integration-pattern` makes the final choice from the options that remain.

## Constraint types

| Type | Source | Example |
|---|---|---|
| System, Salesforce | A platform or governor limit in [limits.md](limits.md) | The org already uses most of `api-daily-requests`, so per-record inbound calls don't fit |
| System, remote | A feature, protocol, or standard the remote system lacks | The ERP has no REST service, so External Services can't call it |
| Process, action | A step in the business process that sets the trigger or the timing | The update happens when a user edits a field, so a record change starts the flow |
| Process, component | A UI component the process requires | The user must click a quick action, so the quick action starts the flow or LWC that calls out |

For each constraint, record the type, the evidence, the options it rules out, and the fallback. The evidence is a limit `id`, a statement from the remote team, or a process owner's decision.

## Common constraints

| Constraint | Rules out | Fallback that stays open |
|---|---|---|
| The remote system has no REST service but offers SOAP | External Services, Apex HTTP callout | Apex SOAP callout from WSDL2Apex classes |
| The remote system has REST but no OpenAPI spec | External Services | Apex HTTP callout |
| The user must see the result before continuing | Every asynchronous option | A synchronous callout from the Apex behind the UI component |
| The user must not wait | A synchronous callout in the UI | A platform event, or a Queueable that calls out |
| The remote system can't subscribe through CometD | A CometD or EMP Connector subscription | A Pub/Sub API subscription |
| No ETL tool or middleware | An ETL batch load | Remote Call-In with Bulk API 2.0 from a script, or a scheduled pull from Salesforce |
| The remote system can't make SOAP calls | SOAP API, Apex SOAP web service | REST API, or an Apex REST service when the payload needs transforming |
| The org runs close to `api-daily-requests` | Frequent per-record inbound calls | Batched calls on a schedule, Bulk API 2.0, or REST Composite |
| The remote system can't call out, and there is no middleware | Every push from the remote system | Salesforce polls the remote API from scheduled Apex or a schedule-triggered flow. Stagger several schedules for a shorter interval. |
| The remote system can't expose an endpoint | Every callout and outbound message | The remote system subscribes to change events or platform events through Pub/Sub API |
| The remote system is reachable only on a private network | A callout over the public internet | A DMZ gateway, middleware, or Private Connect |
| No Apex developers | Apex callouts, Apex services, custom adapters | External Services in a flow, platform events from a flow, an outbound message, or Salesforce Connect with OData |
| Deletes must reach the remote system | An outbound message, which fires only on create and update | Change Data Capture delete events, or a platform event published on delete |
| More than `apex-callouts-per-transaction` calls per transaction | One synchronous transaction | Batch Apex, chained Queueables, or one bulk endpoint on the remote system |

In Remote Call-In, the remote system runs the schedule. A requirement such as "load ERP orders on a schedule with no ETL tool" means the ERP or a script on its side makes the calls.

`arc-sf-integration-pattern` keeps the full fallback table with the trade-off of each switch.
