# Event types by monitoring need

Read this file at step 2. Each row maps a monitoring need to the Event Log File `EventType` value, the matching Event Log Object, and the fields that answer the need. Event Log File field names are upper case CSV columns. Event Log Object fields use the API names shown. When the Event Log Object column says none, use the Event Log File.

## Inbound calls to Salesforce

| Need | EventType | Event Log Object | Fields that answer it |
|---|---|---|---|
| REST API errors, volume, and latency, reads and writes alike | `RestApi` | `RestApiEventLog` | `METHOD`, `ENTITY_NAME`, `STATUS_CODE`, `REQUEST_STATUS`, `RUN_TIME` in ms, `ROWS_PROCESSED`, `REQUEST_SIZE`, `RESPONSE_SIZE`, `CONNECTED_APP_ID`, `USER_ID`, `CLIENT_IP`, `EXCEPTION_MESSAGE` |
| SOAP API calls | `API` | `SoapApiEventLog` | Method, entity, status, and run time columns. Check `LogFileFieldNames` for the current list. |
| Custom Apex REST services | `ApexRestApi` | `ApexRestApiEventLog` | Same columns as `RestApi`, scoped to Apex REST endpoints |
| Custom Apex SOAP services | `ApexSoap` | `ApexSoapApiEventLog` | Class, method, and run time columns |
| Bulk API 2.0 jobs | `BulkApi2` | none | `JOB_ID`, `JOB_STATUS`, `OPERATION_TYPE`, `ENTITY_TYPE`, `RECORDS_PROCESSED`, `RECORDS_FAILED`, `RESULT_SIZE_MB`, `RUN_TIME`, `USER_ID`, `TIMESTAMP` |
| Bulk API 1.0 jobs and batches | `BulkApi`, `BulkApiRequest` | `BulkApiEventLog`, `BulkApiRequestEventLog` | Job and batch identifiers, operation type, success flag, error message. `BulkApiRequest` excludes Bulk API 2.0. |
| Composite requests | `CompositeApi`, `CompositeApiSubrequest` | none | `FAILURE_REASON`, `NUM_RETRIES`, `ALL_OR_NONE`, `RUN_TIME`. Subrequest rows add `METHOD`, `STATUS_CODE`, `SUCCESS`. The `EventLogFile` object records only the parent of a composite request. |
| Total API consumption by client | `ApiTotalUsage` | `ApiTotalUsageEventLog` | `API_FAMILY`, `API_RESOURCE`, `HTTP_METHOD`, `STATUS_CODE`, `CONNECTED_APP_ID`, `CONNECTED_APP_NAME`, `COUNTS_AGAINST_API_LIMIT`, `API_CLIENT_CATEGORY`, `USER_NAME`. No-cost type. |

## Integration identity

| Need | EventType | Event Log Object | Fields that answer it |
|---|---|---|---|
| Integration user logins and failures | `Login` | `LoginEventLog` | `LOGIN_STATUS`, `LOGIN_TYPE`, `API_TYPE`, `SOURCE_IP`, `CLIENT_IP`, `TLS_PROTOCOL`, `CIPHER_SUITE`, `USER_NAME`, `USER_ID`, `LOGIN_KEY`. No-cost type. |
| Session end | `Logout` | `LogoutEventLog` | `LOGIN_KEY` ties the session's events together. No-cost type. |

## Outbound calls from Salesforce

| Need | EventType | Event Log Object | Fields that answer it |
|---|---|---|---|
| Apex callout failures and latency | `ApexCallout` | `ApexCalloutEventLog` | `URL`, `METHOD`, `TYPE`, `STATUS_CODE`, `SUCCESS`, `TIME` in ms, `REQUEST_SIZE`, `RESPONSE_SIZE` |
| Callouts through each Named Credential | `NamedCredential` | `NamedCredentialEventLog` | `NAMED_CREDENTIAL_NAME`, `RUN_TIME`, `CALLER_PACKAGE_NAMESPACE`, `USER_ID` |
| Continuation callouts | `ContinuationCalloutSummary` | `ContCalloutSummaryEventLog` | `URL`, `STATUS_CODE`, `SUCCESS`, `DURATION`, `RESPONSE_SIZE` |
| Apex that runs the integration | `ApexExecution` | `ApexExecutionEventLog` | `ENTRY_POINT`, `QUIDDITY`, `EXEC_TIME`, `CALLOUT_TIME`, `IS_LONG_RUNNING_REQUEST`, `NUMBER_SOQL_QUERIES` |
| Unhandled Apex exceptions | `ApexUnexpectedException` | `ApexUnexpectedExcpEventLog` | `EXCEPTION_TYPE`, `EXCEPTION_CATEGORY`, `EXCEPTION_MESSAGE`, `STACK_TRACE`. No-cost type. |
| Concurrent long-running Apex limit hits | `ConcurrentLongRunningApexLimit` | `ConcurApexLimitEventLog` | `NUMBER_REQUESTS`, `REQUESTS_LIMIT`, `REQUEST_URI`. The limit is `long-running-sync-requests`. |
| Flow runs, including flows that publish or call out | `FlowExecution` | none | `FLOW_VERSION_ID`, `PROCESS_TYPE`, `NUMBER_OF_INTERVIEWS`, `NUMBER_OF_ERRORS`, `TOTAL_EXECUTION_TIME` |

## Salesforce Connect

| Need | EventType | Event Log Object | Fields that answer it |
|---|---|---|---|
| OData adapter queries | `ExternalODataCallout` | none | `ACTION`, `ENTITY`, `FILTER`, `SELECT`, `STATUS`, `BYTES`, `ROWS_FETCHED`, `TOTAL_MS`, `THROUGHPUT` in rows per second, `RATE_LIMIT_USAGE_PERCENT`, `USER_ID` |
| Custom Apex adapter queries | `ExternalCustomApexCallout` | `ApexExtlCalloutEventLog` | Action, entity, status, and timing columns |
| Cross-org adapter queries | `ExternalCrossOrgCallout` | none | Action, entity, status, and timing columns |

## Event bus usage

Event Monitoring has no event type for platform event publishing and delivery volumes. Query the `PlatformEventUsageMetric` object instead. Turn on Enhanced Usage Metrics to get daily, hourly, and 15-minute segments. Without it, data covers the last 24 hours and daily history. The data covers Pub/Sub API and CometD clients, `empApi` components, and event relays.

## Rules for every row

- Each EventType has its own CSV schema, and Salesforce can change it in any release. Read `LogFileFieldNames` and `LogFileFieldTypes` before you parse a file.
- `CPU_TIME` and `RUN_TIME` can be null or zero for some features.
- Filter on the integration's identity. Use `USER_ID` for the integration user and `CONNECTED_APP_ID` for its External Client App.
- Correlate one API call across logs with the request identifier. See [instrumentation.md](instrumentation.md).
- All types except the no-cost types need Shield or the Event Monitoring add-on.
- Business failures, such as an order the ERP rejected with a 200 response, appear in no event type. The flow's own error log holds them. `arc-sf-integration-error-handling` designs that log.

## Sources

- EventLogFile object and supported event types: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_eventlogfile.htm
- Object reference, Winter '27, with every event type and Event Log Object: https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/object_reference.pdf
- Platform event usage metrics: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-limits-usage-metric.html
- Enhanced Usage Metrics: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-monitor-enhanced-usage.html
