# Instrumentation for gaps in standard events

Read this file at step 5, when no event type in [event-types.md](event-types.md) answers a need. Standard events miss three things: what a custom Lightning web component did, which remote transaction caused a Salesforce request, and business outcomes inside a flow.

## Correlate one request across systems

| Technique | How | Where it shows up |
|---|---|---|
| Request identifier header | The client sends `X-SFDC-REQUEST-ID` with a 32-character OpenTelemetry trace ID or a 22-character alphanumeric ID. | The request identifier field of every Event Monitoring log for that call. Query the logs by that value to see all work the call caused. |
| ApiEvent additional info | The client sends headers named `x-sfdc-addinfo-<name>`, such as `x-sfdc-addinfo-correlation_id`. Names use letters, digits, and underscores, from 2 to 29 characters after the prefix. Values stop at 255 characters. Only the first 30 valid names are stored. | The `AdditionalInfo` JSON field on `ApiEvent`, for query calls only |

Ask the remote team to send the request identifier on every call. It joins the remote system's logs to Salesforce logs without matching on timestamps.

## Custom Lightning web components

Use the Custom Component Instrumentation API when a custom component's own actions must be reported.

1. Turn on **Lightning Logger Events** in Event Monitoring Settings, or set `enableLightningLoggerEvents` in the `EventSettings` metadata type. It needs Shield or the Event Monitoring add-on.
2. In the component, import `log` from `lightning/logger` and call `log()` with a string or an object. The API stringifies objects.
3. Read the results in the `LightningLogger` Event Log File or the `LightningLoggerEventLog` object.

Constraints:

- It works in Lightning web components only, not Aura components.
- It works in Lightning Experience, not in the Salesforce mobile app.
- One message is at most `lightning-logger-message-size`. The org accepts at most `lightning-logger-events-per-minute`.
- The browser sends logs in batches. Logs still waiting in the browser are lost when the connection drops or the session expires.
- Never log field values that classification marks confidential. `arc-sf-integration-security` owns that classification.

## Business outcomes

A callout that returns HTTP 200 with a rejection in its body, or an event a subscriber discarded, looks like success to Event Monitoring. The flow writes these outcomes to its own error log, and `arc-sf-integration-error-handling` designs that log. This skill then alerts on the log, with a report or a scheduled query on it.

## Platform Tracing

The `EventSettings` field `enablePlatformTracing` controls Platform Tracing, which publishes `TraceSpanEvent`. Name `platform-tracing-configure` only when the design turns that setting on or off.

## Sources

- Request identifier for log correlation, in the EventLogFile object: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_eventlogfile.htm
- ApiEvent AdditionalInfo: https://developer.salesforce.com/docs/platform/platform-events/guide/sforce-api-objects-apievent.html
- Lightning Logger event type: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_eventlogfile_lightninglogger.htm
- lightning/logger module: https://developer.salesforce.com/docs/component-library/bundle/lightning-logger/documentation
- EventSettings metadata: https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/meta_eventsettings.htm
