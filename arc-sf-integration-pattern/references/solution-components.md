# Components to build, per mechanism

Read this at step 6. Copy the rows for each chosen mechanism into the build list in [decision-record.md](decision-record.md), with the skill that builds each one. Drop rows that already exist in the org and say so.

Build skills named below:

- **sf-skills `integration` plugin** ([forcedotcom/sf-skills](https://github.com/forcedotcom/sf-skills)): `integration-connectivity-generate` (Named and External Credentials, External Services, REST and SOAP callouts, platform events), `integration-connectivity-connected-app-configure` (External Client App or Connected App, OAuth settings), `integration-eventing-cdc-configure` (CDC channel members, enrichment, filters), `integration-eventing-subscription-configure` (ManagedEventSubscription), `platform-salesforce-connect-adapter-generate` (custom Salesforce Connect adapters).
- **`arc-salesforce-engineering`**: Apex, LWC, Flow, permission sets and other metadata in an SFDX project, with tests.
- **`arc-sf-jwt-bearer`**: RSA key pair and JWT bearer flow testing for a server-to-server client.
- **`arc-sf-integration-auth`**: decides the auth for every credential and client app row before it is built.
- **Optional, infrastructure as code:** the `alchemy-salesforce` npm provider manages `Salesforce.NamedCredential`, `Salesforce.ExternalCredential`, `Salesforce.ExternalCredentialPrincipalAccess`, `Salesforce.ExternalCredentialSecret`, `Salesforce.ExternalClientApp`, `Salesforce.RemoteSiteSetting`, `Salesforce.CspTrustedSite` and `Salesforce.PermissionSetAssignment`. Offer it for those resources only, when the user already deploys with Alchemy or asks for IaC.

## Outbound

| Mechanism | Salesforce components | Remote side provides | Build with |
|---|---|---|---|
| External Services | External Credential + Named Credential; External Service registration from the schema; permission set granting the External Credential principal; flow (screen, quick action or record-triggered async path) calling the generated action and handling the fault path | OpenAPI 2.0/3.0 schema covering the operations used; the HTTPS API | Credentials and registration: `integration-connectivity-generate`; flow and permission set: `arc-salesforce-engineering` |
| Apex HTTP callout | External + Named Credential; Apex service class (`callout:` endpoint, explicit timeout, status handling); `@AuraEnabled` controller or Queueable; `HttpCalloutMock` tests; LWC or flow entry point; permission set | HTTPS API and its documentation | Callout class scaffold: `integration-connectivity-generate`; LWC, tests, permission set: `arc-salesforce-engineering` |
| Apex SOAP callout | External + Named Credential; WSDL2Apex stub and type classes (sync, and async if a continuation is used); wrapper service class; `WebServiceMock` tests; entry point; permission set | A WSDL Apex can import; the SOAP endpoint | `integration-connectivity-generate`, then `arc-salesforce-engineering` |
| Outbound message | Outbound message definition (object, endpoint, sending user, fields); record-triggered flow on create or update with the outbound message action; Send Outbound Messages permission for the sending user | Listener built from the message's generated WSDL that deduplicates by notification ID and returns the acknowledgement; optional callback client with its own OAuth app | `arc-salesforce-engineering` (metadata and flow); callback client app: `integration-connectivity-connected-app-configure` |
| Platform event, Salesforce publishes | High-volume platform event definition (fields, Publish After Commit or Immediately); publisher flow or Apex; permission set with Read on the event for the subscriber's integration user; optional custom channel with a filter | Pub/Sub API subscriber (or middleware) that stores the replay ID | Event definition and publisher: `integration-connectivity-generate`; subscriber client app: `integration-connectivity-connected-app-configure`; managed subscription: `integration-eventing-subscription-configure` |
| Async callout from code | As Apex HTTP or SOAP callout, plus the Queueable (`Database.AllowsCallouts`) or `@future(callout=true)` method and the trigger or flow that enqueues it; retry and failure logging | As above | `arc-salesforce-engineering` |

## Inbound

| Mechanism | Salesforce components | Remote side provides | Build with |
|---|---|---|---|
| REST, SOAP, GraphQL or Bulk API 2.0 call-in | External Client App with the OAuth flow `arc-sf-integration-auth` chose; integration user with an API-only profile or permission set group; permission set granting exactly the objects and fields; External ID fields for upserts | Client using that OAuth flow against the My Domain URL; for SOAP, stubs from the Enterprise or Partner WSDL; for Bulk, job creation, upload, close, poll and failed-row handling | Client app: `integration-connectivity-connected-app-configure` (or `alchemy-salesforce` `ExternalClientApp`); JWT key pair if chosen: `arc-sf-jwt-bearer`; fields and permission sets: `arc-salesforce-engineering` |
| Apex REST service | `global` class with `@RestResource(urlMapping=...)` and one method per HTTP verb used; input validation; tests; permission set granting the class; client app and integration user as above | REST client | `arc-salesforce-engineering`; client app as above |
| Apex SOAP web service | `global` class with `webservice static` methods; its generated WSDL handed to the client; tests; class access; client app and integration user | SOAP client generated from that class WSDL | `arc-salesforce-engineering`; client app as above |
| Platform event, remote publishes | Platform event definition; subscriber platform-event-triggered flow or Apex trigger (batch size up to 2,000 events); Create permission on the event for the integration user | Publisher using REST, SOAP, Bulk or Pub/Sub API | `integration-connectivity-generate` (event), `arc-salesforce-engineering` (subscriber) |

## Data sync and events

| Mechanism | Salesforce components | Remote side provides | Build with |
|---|---|---|---|
| Change Data Capture | Entity selection or custom channel members, optional enrichment fields and filter; integration user with Read on the objects; client app for the subscriber | Pub/Sub API subscriber (or middleware) applying creates, updates, deletes and undeletes idempotently; replay ID storage; resync path | `integration-eventing-cdc-configure`; subscriber client app: `integration-connectivity-connected-app-configure` |
| ETL or middleware with Bulk API 2.0 | As REST call-in; External ID fields; optional `SystemModstamp`-based query for exports | Tool schedules, transforms, loads and reprocesses failed rows | As REST call-in |
| UI update with `empApi` | Platform event or CDC; LWC subscribing through `lightning/empApi` with unsubscribe on disconnect; publisher flow or Apex | Nothing, or a publisher if the change starts remotely | `arc-salesforce-engineering` |

## Virtualization

| Mechanism | Salesforce components | Remote side provides | Build with |
|---|---|---|---|
| Salesforce Connect, OData or cross-org | External data source (OData 2.0, OData 4.0 or cross-org) with a Named Credential; Validate and Sync to create external objects; relationships (lookup, external lookup, indirect lookup); tabs, layouts, list views; restriction rules if users see different rows; permission set | OData producer, or the other org's REST API and a user for it | `integration-connectivity-generate` (credential), `arc-salesforce-engineering` (data source and object metadata, restriction rules) |
| Salesforce Connect, custom adapter | `DataSource.Provider` and `DataSource.Connection` Apex classes with tests; external data source of that type | Any API Apex can call | `platform-salesforce-connect-adapter-generate` |
