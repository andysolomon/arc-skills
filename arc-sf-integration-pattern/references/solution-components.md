# Components to build, per mechanism

Read this file at step 6. Copy the rows for each chosen mechanism into the build list in [decision-record.md](decision-record.md), with the skill that builds each component. Drop components that already exist in the org, and say that you dropped them.

The tables name these build skills:

- The sf-skills `integration` plugin from [forcedotcom/sf-skills](https://github.com/forcedotcom/sf-skills) has five skills:
  - `integration-connectivity-generate` builds Named and External Credentials, External Services, REST and SOAP callouts, and platform events.
  - `integration-connectivity-connected-app-configure` configures an External Client App or Connected App and its OAuth settings.
  - `integration-eventing-cdc-configure` configures CDC channel members, enrichment, and filters.
  - `integration-eventing-subscription-configure` configures a ManagedEventSubscription. Managed event subscriptions are beta.
  - `platform-salesforce-connect-adapter-generate` builds custom Salesforce Connect adapters.
- `arc-salesforce-engineering` builds Apex, LWC, Flow, permission sets, and other metadata in an SFDX project, with tests.
- `arc-sf-jwt-bearer` creates the RSA key pair and tests the JWT bearer flow for a server-to-server client.
- `arc-sf-integration-auth` decides the auth for every credential and client app row before anyone builds it.
- The optional `alchemy-salesforce` npm provider manages these resources as infrastructure as code: `Salesforce.NamedCredential`, `Salesforce.ExternalCredential`, `Salesforce.ExternalCredentialPrincipalAccess`, `Salesforce.ExternalCredentialSecret`, `Salesforce.ExternalClientApp`, `Salesforce.RemoteSiteSetting`, `Salesforce.CspTrustedSite`, and `Salesforce.PermissionSetAssignment`. Offer it only for those resources, and only when the user already deploys with Alchemy or asks for infrastructure as code.

## Outbound

| Mechanism | Salesforce components | Remote side provides | Build with |
|---|---|---|---|
| External Services | External Credential and Named Credential. External Service registration from the schema. Permission set that grants the External Credential principal. A screen flow, quick action flow, or record-triggered flow async path that calls the generated action and handles the fault path. | OpenAPI 2.0 or 3.0 schema that covers the operations used. The HTTPS API. | `integration-connectivity-generate` for the credentials and registration. `arc-salesforce-engineering` for the flow and permission set. |
| Apex HTTP callout | External Credential and Named Credential. Apex service class with a `callout:` endpoint, an explicit timeout, and status handling. `@AuraEnabled` controller or Queueable. `HttpCalloutMock` tests. LWC or flow entry point. Permission set. | HTTPS API and its documentation | `integration-connectivity-generate` for the callout class scaffold. `arc-salesforce-engineering` for the LWC, tests, and permission set. |
| Apex SOAP callout | External Credential and Named Credential. WSDL2Apex stub and type classes, with the async classes if a continuation is used. Wrapper service class. `WebServiceMock` tests. Entry point. Permission set. | A WSDL that Apex can import. The SOAP endpoint. | `integration-connectivity-generate`, then `arc-salesforce-engineering` |
| Outbound message | Outbound message definition with the object, endpoint, sending user, and fields. Record-triggered flow on create or update with the outbound message action. Send Outbound Messages permission for users whose changes fire the message, removed from the listener's callback user. | Listener built from the message's generated WSDL that deduplicates by notification ID and returns the acknowledgement. Optional callback client with its own OAuth app. | `arc-salesforce-engineering` for the metadata and flow. `integration-connectivity-connected-app-configure` for the callback client app. |
| Platform event, Salesforce publishes | High-volume platform event definition with its fields and Publish After Commit or Publish Immediately. Publisher flow or Apex. Permission set with Read on the event for the subscriber's integration user. Optional custom channel with a filter. | Pub/Sub API subscriber, or middleware, that stores the replay ID | `integration-connectivity-generate` for the event definition and publisher. `integration-connectivity-connected-app-configure` for the subscriber client app. `integration-eventing-subscription-configure` for a managed subscription, which is beta. |
| Async callout from code | The Apex HTTP callout or Apex SOAP callout components. Add the Queueable (`Database.AllowsCallouts`) or `@future(callout=true)` method, the trigger or flow that enqueues it, and retry and failure logging. | Same as the Apex HTTP callout or Apex SOAP callout row | `arc-salesforce-engineering` |

## Inbound

| Mechanism | Salesforce components | Remote side provides | Build with |
|---|---|---|---|
| REST, SOAP, GraphQL, or Bulk API 2.0 call-in | External Client App with the OAuth flow that `arc-sf-integration-auth` chose. Integration user with an API-only profile or permission set group. Permission set that grants only the objects and fields the integration needs. External ID fields for upserts. | Client that uses that OAuth flow against the My Domain URL. For SOAP, stubs from the Enterprise or Partner WSDL. For Bulk API 2.0, job creation, upload, close, poll, and failed-row handling. | `integration-connectivity-connected-app-configure`, or `alchemy-salesforce` `ExternalClientApp`, for the client app. `arc-sf-jwt-bearer` for the JWT key pair, if the JWT bearer flow is chosen. `arc-salesforce-engineering` for fields and permission sets. |
| Apex REST service | `global` class with `@RestResource(urlMapping=...)` and one method per HTTP verb used. Input validation. Tests. Permission set that grants the class. Client app and integration user, as in the call-in row. | REST client | `arc-salesforce-engineering`. Client app as in the call-in row. |
| Apex SOAP web service | `global` class with `webservice static` methods. The class's generated WSDL, handed to the client. Tests. Class access. Client app and integration user, as in the call-in row. | SOAP client generated from that class's WSDL | `arc-salesforce-engineering`. Client app as in the call-in row. |
| Platform event, remote publishes | Platform event definition. Platform-event-triggered flow or Apex trigger as the subscriber, with a batch size of up to 2,000 events. Create permission on the event for the integration user. | Publisher that uses REST, SOAP, Bulk, or Pub/Sub API | `integration-connectivity-generate` for the event. `arc-salesforce-engineering` for the subscriber. |

## Data sync and events

| Mechanism | Salesforce components | Remote side provides | Build with |
|---|---|---|---|
| Change Data Capture | Entity selection or custom channel members, with optional enrichment fields and a filter. Integration user with Read on the objects. Client app for the subscriber. | Pub/Sub API subscriber, or middleware, that applies creates, updates, deletes, and undeletes idempotently. Replay ID storage. Resync path. | `integration-eventing-cdc-configure`. `integration-connectivity-connected-app-configure` for the subscriber client app. |
| ETL or middleware with Bulk API 2.0 | Same as the REST call-in row, with External ID fields. Optional query by `SystemModstamp` for exports. | Tool that schedules, transforms, loads, and reprocesses failed rows | Same as the REST call-in row |
| UI update with `empApi` | Platform event or CDC. LWC that subscribes through `lightning/empApi` and unsubscribes on disconnect. Publisher flow or Apex. | Nothing, or a publisher if the change starts in the remote system | `arc-salesforce-engineering` |

## Virtualization

| Mechanism | Salesforce components | Remote side provides | Build with |
|---|---|---|---|
| Salesforce Connect, OData or cross-org | External data source of type OData 2.0, OData 4.0, or cross-org, with a Named Credential. Validate and Sync to create external objects. Lookup, external lookup, and indirect lookup relationships. Tabs, layouts, and list views. Restriction rules if users see different rows. Permission set. | OData producer, or the other org's REST API and a user for it | `integration-connectivity-generate` for the credential. `arc-salesforce-engineering` for the data source, the object metadata, and restriction rules. |
| Salesforce Connect, custom adapter | `DataSource.Provider` and `DataSource.Connection` Apex classes with tests. External data source of that type. | Any API that Apex can call | `platform-salesforce-connect-adapter-generate` |
