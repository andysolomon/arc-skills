# Pattern catalogue

Read this file at steps 2 to 4. Pick one pattern per flow. A request often holds two flows, such as an initial bulk load and an ongoing change feed. Then take the mechanism marked Best for that pattern unless a constraint rules it out. [limit-workarounds.md](limit-workarounds.md) lists the fallbacks.

The source is Salesforce's [Integration Patterns and Practices](https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/integration_patterns_and_practices.pdf) guide. Its examples still name Workflow Rules, PushTopic, and CometD subscribers. The tables below use their current replacements.

## Choose the pattern

| Pattern | Direction | Timing | Category | Pick when |
|---|---|---|---|---|
| Request and Reply | Salesforce calls the remote system | Synchronous. Salesforce waits and uses the reply. | Process or data | A user or process can't continue without the remote answer, such as a price, a credit check, or an order number |
| Fire and Forget | Salesforce calls or notifies the remote system | Asynchronous. The remote system acknowledges, does the work later, and may report back in a separate transaction. | Process | Something must happen in the remote system, and nobody in Salesforce waits for it |
| Batch Data Synchronization | Either direction | Scheduled or continuous deltas at large volume | Data | Records are copied between systems, as in an initial load, a nightly sync, or replication |
| Remote Call-In | The remote system calls Salesforce | Usually synchronous per call | Process or data | The remote system creates, reads, updates, or deletes Salesforce data, or starts Salesforce logic |
| UI Update from Data Changes | Salesforce or a remote publisher to an open Salesforce page | Real-time push | Data | A user with the page open must see a change without refreshing |
| Data Virtualization | Salesforce reads remote data live and can write it | Real time, with nothing copied | Virtual | The data is big or owned elsewhere, and users need to see, search, or report on it inside Salesforce without a copy |
| Publish/Subscribe | Either direction, through the event bus | Asynchronous, one-to-many | Process | A business event must reach one or more consumers that the publisher shouldn't know about |

Break a tie with these rules:

- "Show it now" is Request and Reply. "Make it happen" is Fire and Forget.
- "Keep in step" at volume is Batch Data Synchronization. One record at a time from the remote system is Remote Call-In.
- "Don't copy it" is Data Virtualization. If the data must be in Salesforce for sharing, offline use, automation, or full reporting, the flow is Batch Data Synchronization instead.
- One known consumer with a SOAP listener is Fire and Forget with an outbound message. Several consumers, or consumers that will change, are Publish/Subscribe.

## Mechanisms by pattern

In the Fit column, Best is the default. Good fits when you state a reason. Poor fits only when a constraint forces it.

### Request and Reply

| Mechanism | Fit | Notes |
|---|---|---|
| External Services action in a screen flow or quick action | Best | Needs a REST service with an OpenAPI spec. Needs no code. Flow Builder's HTTP Callout action creates an External Service for you. |
| Apex HTTP callout, or SOAP callout through WSDL2Apex classes, from an LWC's Apex controller | Best | Fits when there is no spec, the service is SOAP, the UI is custom, or you need control of headers and timeouts. [outbound-options.md](outbound-options.md) has the details. |
| Continuation from the LWC's Apex | Good | Fits when remote latency is high. The user still waits, and the parallel-callout and response-size caps are lower. |
| Callout from batch Apex | Poor | Makes per-record calls in bulk. Limits reset in each batch transaction. |
| Callout from a trigger | Not possible synchronously | A trigger can call out only asynchronously, so the flow becomes Fire and Forget. |

### Fire and Forget

| Mechanism | Fit | Notes |
|---|---|---|
| Platform event published by a record-triggered flow | Best | Needs no code. The remote system or middleware subscribes with Pub/Sub API. If subscribers read the committed record, set Publish After Commit. |
| Platform event published from Apex | Good | Fits when the payload needs logic that a flow can't build |
| Outbound message from a record-triggered flow | Good | The remote system runs a SOAP listener. Needs no code in Salesforce. Salesforce retries until the listener acknowledges. Fires only on create and update, never on delete. |
| HTTP callout or External Services action in a record-triggered flow's asynchronous path | Good | The remote system exposes REST. Needs no code. You own retries and failure alerts. |
| Queueable (`Database.AllowsCallouts`) or `@future(callout=true)` from a trigger or LWC | Poor | You build guaranteed delivery and retries yourself |
| Callout from batch Apex | Poor | Fits only scheduled bulk pushes |

### Batch Data Synchronization

| Mechanism | Data master | Fit | Notes |
|---|---|---|---|
| Change Data Capture to a Pub/Sub API client or middleware subscriber | Salesforce | Best | Sends create, update, delete, and undelete deltas. The initial load still needs a bulk export. |
| ETL or middleware loading through Bulk API 2.0 | Remote | Best | Upsert on an External ID field |
| ETL or middleware reading Salesforce with a Bulk API 2.0 query, or a REST or SOAP query by `SystemModstamp` | Salesforce | Good | Fits when there is no change-event subscriber |
| Per-record Remote Call-In or callouts | Either | Poor | Makes many small calls and competes for API requests and record locks |
| Scheduled Apex or schedule-triggered flow pulling from the remote API | Remote | Poor | Fits only when the remote system can't push and Salesforce can't subscribe to it |

### Remote Call-In

| Mechanism | Fit | Notes |
|---|---|---|
| REST API with sObject resources, sObject Collections, and Composite | Best | For JSON or XML clients. Covers CRUD, query, and upsert by External ID. |
| SOAP API with the Enterprise or Partner WSDL | Best | For contract-first SOAP clients, and for calls only SOAP has, such as `convertLead()` |
| Bulk API 2.0 | Best above 2,000 records | Runs asynchronous CSV jobs. See [salesforce-apis.md](salesforce-apis.md). |
| GraphQL API | Good | Fits when the client needs related records across objects in one round trip |
| Platform event published through REST, SOAP, Bulk, or Pub/Sub API | Good | The remote system reports that something happened, and Salesforce reacts asynchronously. The flow is inbound Publish/Subscribe. |
| Apex REST or Apex SOAP web service | Poor unless needed | Fits only when one call must write several objects in one transaction or apply logic before commit. You own the code. |

[salesforce-apis.md](salesforce-apis.md) has the details and selection rules.

### UI Update from Data Changes

| Mechanism | Fit | Notes |
|---|---|---|
| Platform event or change event, with the LWC subscribing through `lightning/empApi` | Best | Delivery and order aren't guaranteed. Each subscribed user counts toward event delivery. |
| PushTopic or generic streaming | Don't choose | Legacy products. CDC replaces PushTopic, and platform events replace generic events. |
| Polling from the LWC | Poor | Fits only when no event can be published |

### Data Virtualization

| Mechanism | Fit | Notes |
|---|---|---|
| Salesforce Connect with an OData 2.0 or 4.0 adapter, the cross-org adapter, or a custom adapter built with the Apex Connector Framework | Best | External objects appear in list views, detail pages, related lists, feeds, and reports, with limited reporting. Writes are optional. Salesforce Connect is a paid add-on. Cross-org callouts count against the provider org's API requests. |
| Request and Reply callout behind an LWC | Poor | Fits when there is no OData and nobody wants to write an adapter, or when users need per-user filtering that the adapter can't give |

Restriction rules limit rows per user on OData 2.0, OData 4.0, and cross-org external objects. They don't work on custom-adapter external objects. Sharing rules and org-wide defaults don't apply to external objects.

### Publish/Subscribe

| Mechanism | Fit | Notes |
|---|---|---|
| Custom high-volume platform event | Best | Publishers are Flow, Apex, the REST, SOAP, and Bulk APIs, and Pub/Sub API. Subscribers are Apex triggers, platform-event-triggered flows, LWCs through `empApi`, external Pub/Sub API clients, and event relays. |
| Change Data Capture | Best for record changes | You maintain no custom payload |
| Standard-volume platform event | Don't choose | Retires in Summer '27. New definitions are high-volume. |

## What the remote system must support

Check each row against the remote system at step 4. "Unknown" becomes an open question in the decision record.

| Mechanism | Remote system must support |
|---|---|
| External Services | A REST API described by an OpenAPI 2.0 or 3.0 schema in JSON or YAML, within `external-services-schema-size`. Salesforce reaches the API over HTTPS. |
| Apex HTTP callout | An HTTPS endpoint that Salesforce reaches over the public internet, unless a private connection exists |
| Apex SOAP callout | WSDL 1.1, SOAP 1.1, and WS-I Basic Profile 1.1 over HTTP or HTTPS. The WSDL uses document/literal wrapped style, has one portType, one binding, and one service, and imports no external schemas. |
| Outbound message | A SOAP listener built from the WSDL that Salesforce generates for that message, so Salesforce owns the contract. The listener returns an acknowledgement and tolerates duplicates and out-of-order delivery. |
| Platform event or CDC, external subscriber | A Pub/Sub API client, or middleware that has one. Pub/Sub API uses gRPC over HTTP/2 and has clients in 11 supported languages. The subscriber stores the replay ID for catch-up. |
| REST API call-in | An HTTPS client that sends JSON or XML and holds an OAuth 2.0 access token |
| SOAP API call-in | A SOAP client generated from the Enterprise WSDL, which is typed and specific to one org, or from the Partner WSDL, which is loosely typed and works with any org |
| Bulk API 2.0 | A REST client that creates jobs, uploads CSV, closes jobs, and polls for results |
| GraphQL API | A GraphQL-over-HTTPS client |
| Apex SOAP web service | A SOAP client generated from the WSDL of that Apex class |
| Apex REST service | Same as REST API call-in |
| Salesforce Connect | An OData 2.0 or 4.0 producer, another Salesforce org, or, for a custom adapter, any API that Apex can call |

`arc-sf-integration-auth` decides the inbound OAuth flow, client app, and credentials for each row.
