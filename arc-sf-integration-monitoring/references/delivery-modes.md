# How the data arrives

Read this file at step 3. Pick one mode per monitoring need. The mode sets how fresh the data is, how long it lasts, and how you query it. Delays and retention periods are rows in [limits.md](limits.md).

## Modes

| Mode | Freshness | Retention | How you read it | Pick when |
|---|---|---|---|---|
| Event Log File, daily | `elf-daily-delay` | `elf-retention-licensed`, or `elf-free-types-retention` without a license | SOQL on `EventLogFile` filtered by `EventType` and `LogDate`, then download the base64 CSV in `LogFile`. The Event Log File Browser in Setup and the Event Monitoring Analytics app also read it. | A trend report, a daily failure report, or a feed into an external SIEM or BI tool. It is the complete record. |
| Event Log File, hourly | `elf-hourly-delay` | Same as daily. One REST API guide page still says 30 days, so confirm in the org. | Same query with `Interval = 'Hourly'`. Late events arrive in a new file for the same hour with a higher `Sequence`. | A report that must be fresher than a day and can tolerate gaps. Reconcile against the daily file. |
| Event Log Object | Near real time | `elo-history` | SOQL on the `<Name>EventLog` object. Each query spans at most `elo-query-window`, filtered on `Timestamp`. | A threshold check that runs every few minutes, or interactive investigation, for an EventType that has an Event Log Object. |
| Stored real-time event | Captured as the action happens | `rtem-stored-retention` | SOQL on the storage object, a big object for most events. Big objects filter only on their index fields. `ApiEvent` filters only on `EventDate` and `EventIdentifier`. Scan other fields with batch Apex or Bulk API. | Long history of logins, API queries, or threat detections beyond Event Log File retention. |
| Streamed real-time event | Seconds | None after delivery. The subscriber keeps what it needs. | A Pub/Sub API client subscribed to `/event/<StreamName>`. A custom platform event channel can group several monitoring events into one stream, within `rtem-custom-channels` and `rtem-channel-members`. | An external monitor or SIEM must react within seconds. |
| Transaction security policy | Evaluated during the user's action | None. Notifications and the stored event remain. | Condition Builder or an Apex class that implements `TxnSecurity.EventCondition`. See [alerts-and-policies.md](alerts-and-policies.md). | A person must be told the moment one action matches a condition, for an event that supports policies. |

Real-Time Event Monitoring events count toward neither the event publishing nor the event delivery allocation. System protection limits still apply.

Every mode except the no-cost Event Log File types needs Shield or the Event Monitoring add-on. The reader also needs these permissions:

| Mode | Permissions |
|---|---|
| Event Log File | View Event Log Files and API Enabled. View All Data also grants read access. |
| Event Log Object | View Event Log Object Data, and the org must have Event Log Objects turned on |
| Stored or streamed real-time event | View Real-Time Event Monitoring Data |

## Real-time events that matter for integrations

Turn on storage and streaming per event in Event Manager in Setup, or deploy the `RealTimeEventSettings` metadata type with one entry per entity name. An event that is off in Event Manager produces no stream and no stored rows, even with a license.

| Stream to subscribe to | Storage object | Policy | What it catches |
|---|---|---|---|
| `ApiEventStream` | `ApiEvent` | yes | API queries. See the coverage rule below. |
| `ApiAnomalyEvent` | `ApiAnomalyEventStore` | yes | Unusual patterns in how a user calls the API |
| `BulkApiResultEvent` | `BulkApiResultEventStore` | yes | Downloads of Bulk API results |
| `LoginEventStream` | `LoginEvent` | yes | Every login, with `SourceIp`, `LoginType`, `Status`, `UserId`, `TlsProtocol` |
| `LoginAsEventStream` | `LoginAsEvent` | yes | An admin logging in as another user |
| `LogoutEventStream` | `LogoutEvent` | no | UI logouts. A session timeout records nothing unless Force logout on session timeout is on. |
| `CredentialStuffingEvent` | `CredentialStuffingEventStore` | yes | A successful login during a credential stuffing attack |
| `SessionHijackingEvent` | `SessionHijackingEventStore` | yes | A session taken over with a stolen session identifier |
| `LoginAnomalyEvent` | `LoginAnomalyEventStore` | yes | Logins that look malicious |
| `PermissionSetEvent` | `PermissionSetEventStore` | yes | Permission set and permission set group changes, such as a new grant to the integration user |
| `FileEvent` | `FileEventStore` | yes | File downloads, previews, and uploads |
| `ReportEventStream` | `ReportEvent` | yes | Report runs |
| `ListViewEventStream` | `ListViewEvent` | yes | List view access, including through the API |
| `LightningUriEventStream` | `LightningUriEvent` | no | Record creates, views, updates, and deletes in Lightning Experience, with page load time. See [ui-performance.md](ui-performance.md). |
| `ConcurLongRunApexErrEvent` | none | no | A request refused at the concurrent long-running Apex limit. Stream only. |
| none | `IdentityVerificationEvent` | no | Identity verification challenges. Storage only. |
| none | `IdentityProviderEventStore` | no | SAML and OpenID Connect logins where Salesforce is identity provider. Storage only. |

The Policy column comes from the `EventName` values that the `TransactionSecurityPolicy` object accepts. Before you promise an Apex trigger or flow as a subscriber, check the event's Supported Subscribers table in the Platform Events Developer Guide.

## ApiEvent coverage

`ApiEvent` records user-initiated query calls: `query()`, `queryMore()`, and `count()`. Its `Operation` picklist also lists `DeleteHard` and `DeleteSoft`. It records no create, update, or upsert. Its `ElapsedTime` measures query execution only, without the network time to return results. It skips Tooling API calls and calls from the Salesforce mobile app. Its `ConnectedAppId` is null when the call reused an active token, so filter on `UserId` as well.

So `ApiEvent` can't measure a slow write. For write latency use the `RestApi` event type, or `ApexRestApi` for a custom endpoint, and its `RUN_TIME` column.

## Streaming subscribers

New subscribers use Pub/Sub API. EMP Connector was CometD sample code, and older material still shows it. Keep an existing CometD client only until it is replaced. The subscriber authenticates through an OAuth flow that `arc-sf-integration-auth` chooses.

## Monitoring data is not a system of record

- Event Log Files can have gaps after site switches, instance refreshes, or outages.
- A late log file can repeat events from an earlier file. A consumer deduplicates on the request identifier and timestamp.
- A daily incremental file replaces the earlier file for that date. Read the newest by `CreatedDate`.
- Query `EventLogFile` by `CreatedDate` after the last download, so late files are not missed.
- Export anything the business must keep longer than the retention row allows.

## Sources

- Using Event Monitoring, REST API Developer Guide: https://developer.salesforce.com/docs/platform/api-rest/guide/using-resources-event-log-files.html
- Hourly event log files: https://developer.salesforce.com/docs/platform/api-rest/guide/event-log-file-hourly-overview.html
- Real-Time Event Monitoring objects: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-objects-monitoring.html
- ApiEvent: https://developer.salesforce.com/docs/platform/platform-events/guide/sforce-api-objects-apievent.html
- Custom channels for monitoring events: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-subscribe-custom-channels.html
- Which events count toward allocations: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-limits-which-events.html
- TransactionSecurityPolicy EventName values: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_transactionsecuritypolicy.htm
- RealTimeEventSettings metadata: https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/meta_realtimeeventsettings.htm
- EventSettings metadata: https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/meta_eventsettings.htm
- LogoutEvent: https://developer.salesforce.com/docs/platform/platform-events/guide/sforce-api-objects-logoutevent.html
- ConcurLongRunApexErrEvent: https://developer.salesforce.com/docs/platform/platform-events/guide/sforce-api-objects-concurlongrunapexerrevent.html
- Event Log Objects: https://trailhead.salesforce.com/content/learn/modules/event-log-objects-quick-look/query-event-log-data-for-security-and-performance-insights
