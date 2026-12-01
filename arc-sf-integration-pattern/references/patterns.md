# Pattern catalogue

Read this at steps 2 to 4. Pick one pattern per flow: a request often holds two (an initial bulk load plus an ongoing change feed). Then take the best-fit mechanism for that pattern unless a constraint rules it out; [limit-workarounds.md](limit-workarounds.md) lists the fallbacks.

Background: Salesforce's [Integration Patterns and Practices](https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/integration_patterns_and_practices.pdf) guide. Its examples still name Workflow Rules, PushTopic and CometD subscribers; the tables below use their current replacements.

## Choose the pattern

| Pattern | Direction | Timing | Category | Pick when |
|---|---|---|---|---|
| Request and Reply | Salesforce calls the remote system | Synchronous: Salesforce waits and uses the reply | Process or data | A user or process can't continue without the remote answer (price, credit check, order number) |
| Fire and Forget | Salesforce calls or notifies the remote system | Asynchronous: the remote side acknowledges, works later, may report back in a separate transaction | Process | Something must happen over there, and nobody here waits for it |
| Batch Data Synchronization | Either way | Scheduled or continuous delta, large volumes | Data | Records are copied between systems: initial load, nightly sync, replication |
| Remote Call-In | The remote system calls Salesforce | Usually synchronous per call | Process or data | The other system creates, reads, updates or deletes Salesforce data, or starts Salesforce logic |
| UI Update from Data Changes | Salesforce (or a remote publisher) to an open Salesforce page | Real-time push | Data | A user with the page open must see a change without refreshing |
| Data Virtualization | Salesforce reads (and optionally writes) remote data live | Real-time, nothing copied | Virtual | Data is big or owned elsewhere and users need to see, search or report on it inside Salesforce without a copy |
| Publish/Subscribe | Either way, through the event bus | Asynchronous, one-to-many | Process | A business event must reach one or more consumers that the publisher shouldn't know about |

Tie-breakers:

- "Show it now" is Request and Reply; "make it happen" is Fire and Forget.
- "Keep in step" with volume is Batch Data Synchronization; one record at a time from the remote side is Remote Call-In.
- "Don't copy it" is Data Virtualization; if the data must be in Salesforce for sharing, offline use, automation or full reporting, it is a sync instead.
- One known consumer and a SOAP listener: Fire and Forget with an outbound message. Several consumers, or consumers that will change: Publish/Subscribe.

## Mechanisms by pattern

Fit: **Best** is the default, **Good** fits with a stated reason, **Poor** only when a constraint forces it.

### Request and Reply

| Mechanism | Fit | Notes |
|---|---|---|
| External Services action in a screen flow or quick action | Best | REST service with an OpenAPI spec; no code. Flow Builder's HTTP Callout action creates an External Service for you |
| Apex callout (HTTP, or SOAP through WSDL2Apex classes) from an LWC's Apex controller | Best | No spec, a SOAP service, a custom UI, or control of headers and timeouts. Details in [outbound-options.md](outbound-options.md) |
| Continuation from the LWC's Apex | Good | Remote latency is high; the user still waits, but parallel and response-size caps are lower |
| Callout from batch Apex | Poor | Per-record calls in bulk; limits reset per batch transaction |
| Callout from a trigger | Not possible synchronously | A trigger can only call out asynchronously, which makes it Fire and Forget |

### Fire and Forget

| Mechanism | Fit | Notes |
|---|---|---|
| Platform event published by a record-triggered flow | Best | No code. The remote side, or middleware, subscribes with Pub/Sub API. Set Publish After Commit when subscribers read the committed record |
| Platform event published from Apex | Good | Payload needs logic a flow can't build |
| Outbound message from a record-triggered flow | Good | Remote side runs a SOAP listener; no code here; retried until acknowledged. Fires on create and update only, never on delete |
| HTTP callout or External Services action in a record-triggered flow's asynchronous path | Good | Remote exposes REST; no code. You own retries and failure alerts |
| Queueable (`Database.AllowsCallouts`) or `@future(callout=true)` from a trigger or LWC | Poor | You build guaranteed delivery and retries yourself |
| Callout from batch Apex | Poor | Only for scheduled bulk pushes |

### Batch Data Synchronization

| Mechanism | Data master | Fit | Notes |
|---|---|---|---|
| Change Data Capture to a subscriber (Pub/Sub API client or middleware) | Salesforce | Best | Create, update, delete and undelete deltas; initial load still needs a bulk export |
| ETL or middleware loading through Bulk API 2.0 | Remote | Best | Upsert on an External ID field |
| ETL or middleware reading Salesforce (Bulk API 2.0 query, or REST/SOAP query by `SystemModstamp`) | Salesforce | Good | When there is no change-event subscriber |
| Per-record Remote Call-In or callouts | Either | Poor | Chatty; competes for API and locking |
| Scheduled Apex or schedule-triggered flow pulling from the remote API | Remote | Poor | Only when the remote side can neither push nor be subscribed to |

### Remote Call-In

| Mechanism | Fit | Notes |
|---|---|---|
| REST API (sObject resources, sObject Collections, Composite) | Best | JSON or XML clients; CRUD, query, upsert by External ID |
| SOAP API (Enterprise or Partner WSDL) | Best | Contract-first SOAP clients; calls only SOAP has, such as `convertLead()` |
| Bulk API 2.0 | Best above 2,000 records | Asynchronous CSV jobs; see [salesforce-apis.md](salesforce-apis.md) |
| GraphQL API | Good | Client needs related records across objects in one round trip |
| Platform event published through REST, SOAP, Bulk or Pub/Sub API | Good | The remote side reports something happened and Salesforce reacts asynchronously (inbound Publish/Subscribe) |
| Apex REST or Apex SOAP web service | Poor unless needed | Only when one call must do several objects in one transaction or apply logic before commit; it is code to own |

Details and selection rules: [salesforce-apis.md](salesforce-apis.md).

### UI Update from Data Changes

| Mechanism | Fit | Notes |
|---|---|---|
| Platform event or change event, LWC subscribing with `lightning/empApi` | Best | Delivery and order aren't guaranteed; each subscribed user counts toward event delivery |
| PushTopic or generic streaming | Don't choose | Legacy products: CDC replaces PushTopic, platform events replace generic events |
| Polling from the LWC | Poor | Only when an event can't be published |

### Data Virtualization

| Mechanism | Fit | Notes |
|---|---|---|
| Salesforce Connect: OData 2.0 or 4.0 adapter, cross-org adapter, or a custom adapter (Apex Connector Framework) | Best | External objects in list views, detail pages, related lists, feeds and (limited) reports; optional writes. Paid add-on. Cross-org callouts count against the provider org's API requests |
| Request and Reply callout behind an LWC | Poor | No OData and no wish to write an adapter, or per-user filtering the adapter can't give |

Per-user visibility: restriction rules work on OData 2.0, OData 4.0 and cross-org external objects, not custom-adapter ones; sharing rules and org-wide defaults don't apply to external objects.

### Publish/Subscribe

| Mechanism | Fit | Notes |
|---|---|---|
| Custom platform event (high-volume) | Best | Publishers: Flow, Apex, REST/SOAP/Bulk API, Pub/Sub API. Subscribers: Apex trigger, platform-event-triggered flow, LWC (`empApi`), external Pub/Sub API client, event relay |
| Change Data Capture | Best for record changes | No custom payload to maintain |
| Standard-volume platform event | Don't choose | Retiring in Summer '27; new definitions are high-volume |

## What the remote system must support

Check each row against the remote system at step 4. "Unknown" becomes an open question in the decision record.

| Mechanism | Remote system must support |
|---|---|
| External Services | A REST API described by an OpenAPI 2.0 or 3.0 schema (JSON or YAML) within `external-services-schema-size`; HTTPS reachable from Salesforce |
| Apex HTTP callout | HTTPS endpoint reachable from Salesforce (public internet unless a private connection is set up) |
| Apex SOAP callout | WSDL 1.1, SOAP 1.1, WS-I Basic Profile 1.1 over HTTP(S); document/literal wrapped style; one portType, binding and service; no external schema imports |
| Outbound message | A SOAP listener built from the WSDL Salesforce generates for that message (Salesforce owns the contract), returning an acknowledgement; tolerate duplicates and out-of-order delivery |
| Platform event or CDC, external subscriber | A Pub/Sub API client (gRPC over HTTP/2; 11 supported languages) or middleware that has one; replay ID storage for catch-up |
| REST API call-in | An HTTPS client that sends JSON or XML and holds an OAuth 2.0 access token |
| SOAP API call-in | A SOAP client generated from the Enterprise (org-specific, typed) or Partner (any org, loose) WSDL |
| Bulk API 2.0 | A REST client that creates jobs, uploads CSV, closes jobs and polls for results |
| GraphQL API | A GraphQL-over-HTTPS client |
| Apex SOAP web service | A SOAP client generated from the WSDL of that Apex class |
| Apex REST service | Same as REST API call-in |
| Salesforce Connect | An OData 2.0 or 4.0 producer; or another Salesforce org; or any API Apex can call (custom adapter) |

The inbound OAuth flow, client app and credentials for each row belong to `arc-sf-integration-auth`.
