# Outbound: how Salesforce calls the other system

Read this file at step 3 if the pattern is Request and Reply, Fire and Forget, or a callout-based fallback for Data Virtualization. Pick by the remote interface first, then by whether the build must be declarative, then by timing.

## Option selector

| Option | Remote interface | Build | Timing | Pick when | Avoid when |
|---|---|---|---|---|---|
| External Services | REST with an OpenAPI 2.0 or 3.0 schema | Declarative. Each operation becomes a Flow action, and Apex can call it too. | Sync from a screen flow. Async from a record-triggered flow's asynchronous path. | A spec exists or can be written, and admins should maintain the call | No spec, a payload that the External Services schema support can't describe, or a schema over `external-services-schema-size` |
| Apex HTTP callout | Any HTTP or HTTPS API | Apex (`Http`, `HttpRequest`, `HttpResponse`) | Sync from LWC Apex. Async from a Queueable or `@future(callout=true)`. | There is no spec, or you need a custom UI, custom headers, retries, or parsing | The team can't maintain Apex |
| Apex SOAP callout | SOAP with a WSDL that Apex can import | Apex stub classes that WSDL2Apex generates from **Setup > Apex Classes > Generate from WSDL** | Sync or async, as for the Apex HTTP callout | The remote system is SOAP and code is acceptable | The WSDL uses constructs that Apex rejects, listed in the "What the remote system must support" table in [patterns.md](patterns.md). In that case, hand-build the envelope over HTTP. |
| Outbound message | A SOAP listener that implements the WSDL Salesforce generates | Declarative. An outbound message definition and a record-triggered flow action. | Async only | A no-code field push on create or update to a SOAP listener, with built-in retry | Deletes, data from related records, or a remote system that can't host SOAP. For related records, use the callback in the rules below. |
| Platform event | The remote system subscribes through Pub/Sub API instead of exposing an endpoint | Declarative publish from Flow, or Apex | Async | The remote system can't or shouldn't expose an endpoint, or there are several consumers | The remote system can run neither a subscriber nor middleware |

## Where a callout can start

| Starting point | Allowed | Use for |
|---|---|---|
| LWC calling an `@AuraEnabled` Apex method | Sync or async callout | Request and Reply with a custom UI |
| Screen flow, or quick action launching a flow | External Services or HTTP Callout action, or an invocable Apex action | Declarative Request and Reply |
| Record-triggered flow | Callouts from the asynchronous path only, the outbound message action, and platform event publishing | Fire and Forget on record change |
| Apex trigger | Async only, through a Queueable or `@future(callout=true)` | Fire and Forget with code |
| Schedule-triggered flow or scheduled Apex | Callouts allowed | Polling a remote system that can't push |
| Batch Apex (`Database.AllowsCallouts`) | Callouts in each batch transaction | Scheduled bulk pushes |
| Experience Cloud page | A Flow component calling External Services is the declarative route | Portal users updating a remote system without code |

## Rules for every outbound option

- **Endpoint and auth.** Every callout targets a Named Credential. An External Credential holds the authentication. The Named Credential replaces the remote site setting for that host. Don't store tokens in flows, custom settings, or code. External Services requires a Named Credential. `arc-sf-integration-auth` chooses the protocol and principal.
- **Order inside a transaction.** A callout can't follow uncommitted DML, enqueued async Apex, scheduled Apex, or email in the same transaction. Call out first, or move the callout to async.
- **Timeouts.** Set a timeout on every callout. Check it against `apex-callout-timeout-default`, `apex-callout-timeout-max`, and `apex-callout-cumulative-timeout` in [limits.md](limits.md).
- **Outbound message delivery.** Salesforce delivers each message at least once and retries for `outbound-message-retry-window`. The wait between retries grows up to `outbound-message-max-retry-interval`. Messages can arrive out of order or more than once. The listener deduplicates on the notification ID. A user's changes fire outbound messages only while that user has the Send Outbound Messages permission. Remove it from the user the listener calls back as, so its updates don't loop. To pull related data or avoid stale payloads, send only the record ID. The listener then calls back through the REST or SOAP API with its own OAuth client. Prefer the callback to the Send Session ID option.
- **Mutual TLS.** If the remote system must verify Salesforce, the callout presents a client certificate through `HttpRequest.setClientCertificateName()` or the Named Credential's certificate. Outbound messages present Salesforce's API client certificate, which the listener can require. `arc-sf-integration-auth` chooses the certificate.
- **SOAP security headers.** WSDL2Apex stubs don't do WS-Security. If the service requires message signing, hand-build the envelope or put middleware in front.

## Worked choices

| Situation | Choice |
|---|---|
| A new Project record must create a project in a REST system with an OpenAPI spec, and admins own the integration | A record-triggered flow that calls an External Services action from its asynchronous path |
| HR clicks a button to send compensation to a SOAP service | A quick action launches a flow, and the flow calls invocable Apex that calls the WSDL2Apex stubs |
| Managers need a screen to list, create, and edit employees in a REST system with no spec | An LWC and an Apex controller that make GET, POST, and PATCH HTTP callouts |
| A text field change must reach a SOAP endpoint automatically, with no code | A record-triggered flow that sends an outbound message |
| Portal users must update a remote record without code | A Flow component on the Experience Cloud page that calls an External Services action |
