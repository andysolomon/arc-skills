# Inbound: which Salesforce API the other system calls

Read this at step 3 when the pattern is Remote Call-In, the load side of Batch Data Synchronization, or an external subscriber to events. Then budget the calls against [limits.md](limits.md) at step 5.

## Selector

| Signal from the requirements | API | Why |
|---|---|---|
| Plain CRUD, query or upsert from a JSON client; caller wants the result now | REST API | Synchronous, lightweight, no contract to generate |
| Up to 200 records per request in one call, optional all-or-none | REST sObject Collections | One API request instead of 200 (`rest-sobject-collections-records`) |
| Several dependent operations (create parent, then child with its ID) in one round trip | REST Composite or Composite Graph | Output of one subrequest feeds the next; all-or-none; counts as one API request |
| More than about 2,000 records per run, or hundreds of thousands to millions | Bulk API 2.0 | Asynchronous CSV jobs with per-row results; Salesforce batches for you |
| Client is contract-first SOAP, or needs a SOAP-only call such as `convertLead()` | SOAP API (Enterprise WSDL for one org, Partner WSDL for many) | Typed contract; same data access as REST |
| Client needs related records across several objects shaped in one request | GraphQL API | One round trip, client picks fields; mutations are GA from API v66.0 |
| Remote side must react to Salesforce changes but can't expose an endpoint | Pub/Sub API subscription to CDC or platform events | Remote side pulls a stream; replay within `event-retention-hours` |
| Remote side reports a business event for Salesforce to handle asynchronously | Publish a platform event (REST, SOAP, Bulk or Pub/Sub API) | Decoupled; Pub/Sub API publishing doesn't consume `api-daily-requests` |
| One call must touch several objects in one transaction, or validate and transform before commit | Apex REST service (`@RestResource`) or Apex SOAP web service (`webservice` methods) | Custom transaction boundary; it's code to own, so prefer Composite when it can do the job |
| Deploy or retrieve configuration | Metadata API (the `sf` CLI wraps it) | Not a data integration; hand to `arc-salesforce-engineering` |

Out of scope for an integration decision: Tooling API (developer tools), Connect REST API (Chatter, Experience Cloud, CMS UIs), Analytics REST API (CRM Analytics assets). Name them only when the requirement is literally about those assets.

## Facts that change the choice

- **Records per request.** 200 is the cap for a SOAP create, update or delete call (`soap-records-per-call`) and for a REST sObject Collections request; a plain REST sObject call is one record. It is not a REST API-wide rule.
- **Transactions.** SOAP and REST calls can't share one transaction across calls; Composite with all-or-none, or an Apex service, gives one transaction per call. By default each record is committed separately and partial success is allowed.
- **Bulk API 2.0 flow.** Create the ingest job, upload the CSV, close the job (set it to UploadComplete), poll job status, download successful, failed and unprocessed rows, and re-submit the failures. Monitor in Setup > Bulk Data Load Jobs. Bulk API 1.0's "10,000 records per batch" is not a Bulk API 2.0 limit; Bulk 2.0 limits are by records per 24 hours and upload size.
- **Upserts.** Key every call-in and load on an External ID field so retries are idempotent.
- **Access.** Every inbound API runs as the authenticated user and enforces that user's object and field permissions; give the integration its own user and permission set.
- **Event subscribers.** New external subscribers use Pub/Sub API (gRPC, HTTP/2, flow control, replay, 11 supported languages). CometD Streaming API is for existing clients; EMP Connector is deprecated sample code. PushTopic and generic events are legacy.
- **Authentication.** Every inbound client authenticates with OAuth 2.0 against the org's My Domain URL. Username-password and SOAP `login()` are on their way out (`login()` retires in Summer '27); the flow choice is `arc-sf-integration-auth`.

## API budget

Do this at step 5 for every inbound flow:

1. Count requests per day per flow: records per day / records per request, plus queries and retries. Composite and sObject Collections count as one request each.
2. Add existing consumers (the org's current API usage from System Overview or the `limits` resource).
3. Compare with `api-daily-requests` for the org's edition and licenses.
4. Above about 70% of the allocation (a working margin, not a Salesforce number), change the design (Bulk API 2.0, Composite, scheduling, caching) or plan add-on calls; at the limit, the client queues and retries later instead of failing records.
5. Check `api-concurrent-long-requests` when calls can run 20 seconds or longer, and `event-delivery-per-24h` for each external event subscriber.

## Point-to-point or middleware

Point-to-point (one client, one API) is fine for one or two systems. When several systems share the same Salesforce data or logic, put middleware in front (for example MuleSoft with system, process and experience API layers): one integration user and one budget, transformation and orchestration outside Salesforce, and Salesforce sees one well-behaved client. Record the choice; the middleware build itself isn't this skill.
