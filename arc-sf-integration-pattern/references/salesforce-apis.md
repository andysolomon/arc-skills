# Inbound: which Salesforce API the other system calls

Read this file at step 3 if the pattern is Remote Call-In or the load side of Batch Data Synchronization, or if the flow has an external event subscriber. Then budget the calls against [limits.md](limits.md) at step 5.

## Selector

| Signal from the requirements | API | Why |
|---|---|---|
| Plain CRUD, query, or upsert from a JSON client, and the caller wants the result now | REST API | Synchronous and lightweight, with no contract to generate |
| Up to 200 records in one request, with optional all-or-none | REST sObject Collections | One API request instead of 200 (`rest-sobject-collections-records`) |
| Several dependent operations in one round trip, such as creating a parent and then a child with the parent's ID | REST Composite or Composite Graph | The output of one subrequest feeds the next. The request counts as one API request. Set `allOrNone` on Composite to roll back on any error. Each graph in Composite Graph is always all-or-none. |
| More than about 2,000 records per run, or hundreds of thousands to millions | Bulk API 2.0 | Asynchronous CSV jobs with per-row results. Salesforce creates the batches for you. |
| The client is contract-first SOAP, or needs a SOAP-only call such as `convertLead()` | SOAP API, with the Enterprise WSDL for one org or the Partner WSDL for many | Typed contract, with the same data access as REST |
| The client needs related records across several objects, shaped in one request | GraphQL API | One round trip, and the client picks the fields. Check current docs for the API version that supports mutations. |
| The remote system must react to Salesforce changes but can't expose an endpoint | Pub/Sub API subscription to CDC or platform events | The remote system pulls a stream and can replay within `event-retention-hours` |
| The remote system reports a business event for Salesforce to handle asynchronously | Publish a platform event through REST, SOAP, Bulk, or Pub/Sub API | Decoupled. Publishing through Pub/Sub API doesn't consume `api-daily-requests`. |
| One call must touch several objects in one transaction, or validate and transform before commit | Apex REST service (`@RestResource`) or Apex SOAP web service (`webservice` methods) | Custom transaction boundary. You own the code, including its access checks, so prefer Composite when Composite can do the job. |
| Deploy or retrieve configuration | Metadata API, which the `sf` CLI wraps | Not a data integration. Hand it to `arc-salesforce-engineering`. |

Three APIs are out of scope for an integration decision. Tooling API is for developer tools. Connect REST API is for Chatter, Experience Cloud, and CMS UIs. Analytics REST API is for CRM Analytics assets. Name one of them only when the requirement is about those assets.

## Facts that change the choice

- **Records per request.** 200 is the cap for a SOAP create, update, or delete call (`soap-records-per-call`) and for a REST sObject Collections request. A plain REST sObject call carries one record. The 200 cap is not a REST API-wide rule.
- **Transactions.** Separate SOAP or REST calls can't share one transaction. Composite with all-or-none, or an Apex service, gives one transaction per call. By default, Salesforce commits each record separately and allows partial success.
- **Bulk API 2.0 job flow.** The client creates the ingest job, uploads the CSV, and closes the job by setting its state to `UploadComplete`. Then it polls job status, downloads the successful, failed, and unprocessed rows, and resubmits the failures. Monitor jobs in **Setup > Bulk Data Load Jobs**. The 10,000-records-per-batch limit belongs to Bulk API 1.0, not Bulk API 2.0. Bulk API 2.0 limits records per 24 hours and upload size.
- **Upserts.** Key every call-in and load on an External ID field so retries are idempotent.
- **Access.** REST, SOAP, GraphQL, Bulk API 2.0, and Pub/Sub API calls run as the authenticated user and enforce that user's object permissions, field-level security, and sharing. Custom Apex services don't by default. Apex SOAP `webservice` methods run in system context, and Apex REST classes saved at API 66.0 or earlier run in system mode. Declare every custom service `with sharing` and run its queries and DML in user mode, as `arc-sf-integration-security` says. Give the integration its own user and permission set.
- **Event subscribers.** New external subscribers use Pub/Sub API, which has gRPC over HTTP/2, flow control, replay, and clients in 11 supported languages. CometD Streaming API is for existing clients. EMP Connector is deprecated sample code. PushTopic and generic events are legacy.
- **Authentication.** Every inbound client authenticates with OAuth 2.0 against the org's My Domain URL. Salesforce retires the username-password OAuth flow for connected apps on February 20, 2027, and SOAP `login()` in Summer '27. `arc-sf-integration-auth` chooses the OAuth flow.

## API budget

Run these steps at step 5 for every inbound flow:

1. Count requests per day for each flow. The count is records per day divided by records per request, plus queries and retries. A Composite or sObject Collections request counts as one request. A Composite Batch request counts each subrequest.
2. Add the org's current API usage from System Overview or the `limits` resource.
3. Compare the total with `api-daily-requests` for the org's edition and licenses.
4. Above about 70% of the allocation, change the design or plan add-on calls. The 70% figure is a working margin, not a Salesforce number. Design changes include Bulk API 2.0, Composite, scheduling, and caching. At the limit, the client queues and retries later instead of failing records.
5. If calls can run 20 seconds or longer, check `api-concurrent-long-requests`. For each external event subscriber, check `event-delivery-per-24h`.

## Point-to-point or middleware

A point-to-point design connects one client to one API. It fits one or two systems. When several systems share the same Salesforce data or logic, put middleware in front, such as MuleSoft with system, process, and experience API layers. Middleware gives one integration user and one API budget, and it moves transformation and orchestration outside Salesforce. Salesforce then sees one well-behaved client. Record the choice in the decision record. This skill doesn't cover the middleware build.
