# What the remote system must support, per pattern

Read this file at step 5, once per remote system. Mark each row met, not met, or unknown in the record. An unknown row becomes an open question for the remote team. A row that is not met becomes a constraint in [constraints.md](constraints.md).

Each row covers four lenses. A standard is a specification the remote system must follow. A protocol is what the remote side must implement. A boundary is the scope one call or transaction can cover. A limit is a platform figure in [limits.md](limits.md).

The sources are [Integration Patterns and Practices](https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/integration_patterns_and_practices.pdf) and the [ExternalDataSource metadata type](https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/meta_externaldatasource.htm). The guide still names CometD subscribers and PushTopic. The table below uses their current replacements.

| Pattern | Mechanism | Remote system must support | Boundary | Limit ids |
|---|---|---|---|---|
| Request and Reply | Apex HTTP callout | An HTTPS endpoint that Salesforce reaches over the public internet or a private link. A reply within the callout timeout. | One Apex transaction holds all callouts, before any DML | `apex-callouts-per-transaction`, `apex-callout-timeout-max`, `apex-callout-cumulative-timeout` |
| Request and Reply | External Services | A REST API described by an OpenAPI 2.0 or 3.0 schema | Same as Apex HTTP callout | Same as Apex HTTP callout |
| Request and Reply | Apex SOAP callout | WSDL 1.1, SOAP 1.1, and WS-I Basic Profile 1.1 over HTTP or HTTPS | Same as Apex HTTP callout | Same as Apex HTTP callout |
| Request and Reply | Any mechanism through middleware | Middleware that supports synchronous transport | The middleware's own timeout also applies | Same as Apex HTTP callout |
| Fire and Forget | Outbound message | A SOAP listener built from the WSDL that Salesforce generates for the message. It acknowledges each message and tolerates duplicates. | Create and update only | `outbound-message-retry-window` |
| Fire and Forget | Platform event | A Pub/Sub API client, or middleware that has one, that stores the replay ID | Delivery to the subscriber is asynchronous | `platform-event-publish-per-hour`, `event-delivery-per-24h`, `event-retention-hours` |
| Fire and Forget | Async Apex callout | Same as the synchronous Apex HTTP or SOAP callout | Limits reset in each async job | `apex-callouts-per-transaction` |
| Batch Data Synchronization | Change Data Capture | A subscriber application that receives change events through Pub/Sub API and applies them | The initial load needs a separate bulk export | `cdc-selected-entities`, `event-delivery-per-24h`, `event-retention-hours` |
| Batch Data Synchronization | ETL replication | An ETL tool that calls Bulk API 2.0, or the REST or SOAP API, over HTTPS. Middleware that supports asynchronous transport. | One Bulk API 2.0 job per object and operation | `bulk-api-threshold-records`, `bulk-v2-records-per-24h`, `api-daily-requests` |
| Remote Call-In | REST, SOAP, or Bulk API 2.0, or an Apex REST or SOAP service | A client for that API that holds an OAuth 2.0 access token | One SOAP API call is one transaction, and a transaction can't span calls. One call can write several objects. REST Composite groups related writes into one call. | `soap-records-per-call`, `rest-sobject-collections-records`, `api-daily-requests`, `api-concurrent-long-requests` |
| UI Update from Data Changes | Platform event or change event, with the LWC subscribing through `lightning/empApi` | A publisher that sends the platform event through a Salesforce API | Delivery and order aren't guaranteed | `event-delivery-per-24h`, which counts each subscribed user |
| Data Virtualization | Salesforce Connect | An OData 2.0, 4.0, or 4.01 producer, another Salesforce org for the cross-org adapter, or any API that a custom Apex Connector Framework adapter can call | The remote system's own rate limits apply to every query | Check current docs |
| Publish/Subscribe | High-volume platform event or Change Data Capture | Subscribers with a Pub/Sub API client. Publishers that call the REST, SOAP, Bulk, or Pub/Sub API. | Subscribers must handle duplicates and replay | `platform-event-publish-per-hour`, `event-delivery-per-24h`, `event-retention-hours` |

`arc-sf-integration-auth` decides the OAuth flow and credentials for every row.
