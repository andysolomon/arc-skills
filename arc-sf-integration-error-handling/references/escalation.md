# Escalation

Read this file at step 6. Each failure point needs three answers: where the error appears, who is told, and what happens when retries run out. Alert rules, dashboards, and Event Monitoring belong to `arc-sf-integration-monitoring`.

## Show the error to a waiting user

| Front end | Handling |
|---|---|
| Screen flow with an External Services action | Branch on the status code that the action returns, and show an error screen for each failure. Add a fault path on the action for errors the schema doesn't describe. |
| LWC with an imperative Apex call | Wrap the call in `try` and `catch` with `async` and `await`, or add `.catch()` to the promise. Show a toast or an inline message. |
| LWC with `@wire` | Check the `error` property. Guard the code that reads `data` against unexpected shapes. |
| Apex controller behind an LWC | Catch specific exceptions such as `CalloutException` first. Log the details. Throw an `AuraHandledException` with a message that is safe to show. |
| Screen flow that fails without a fault path | Salesforce emails the unhandled fault. Process Automation Settings choose the recipient, either the user who last modified the flow or the Apex Exception Email recipients. Screen flow errors also publish `FlowExecutionErrorEvent`. |

## Log the error

Write each failure to a custom log object. Give it these fields: integration name, flow, record ID, failure point, error code, message, attempt count, status, and the next retry time.

A rollback deletes a log record that was inserted in the failing transaction. To keep the log, publish a platform event with Publish Immediately behavior. A trigger on that event inserts the log record. The event publishes even when the transaction rolls back.

## Where Salesforce reports failures for you

| Source | Where it appears | Who is told |
|---|---|---|
| Outbound message | **Setup > Outbound Messages > View Message Delivery Status**, with attempt counts and a **Retry** action | Nobody by default. Someone must check the page within `outbound-message-retry-window`. |
| Unhandled Apex exception in a trigger or class | Apex exception email | The Apex Exception Email recipients in Setup |
| Batch Apex that implements `Database.RaisesPlatformEvents` | `BatchApexErrorEvent` | Whoever its trigger or flow notifies |
| Queueable job | `AsyncApexJob`, and the transaction finalizer | Whoever the finalizer notifies |
| Platform event trigger in the error state | The event's subscription list in Setup, where you resume the trigger | The trigger's last modifier and the Apex Exception Email recipients |
| Bulk API 2.0 job | **Setup > Bulk Data Load Jobs**, and the failed and unprocessed row results | The client that submitted the job |
| Salesforce Connect write | The `BackgroundOperation` object, through SOQL or the API | Whoever queries it |
| Remote system or middleware | Its own control and error tables | Its own operations team |

## When retries run out

1. Stop retrying at the cap from [retry.md](retry.md).
2. Set the record's sync status to failed, and keep the remote ID field blank.
3. Write the final log entry with the last error.
4. Notify the owning team through a queue, a case, or an email alert. Name one person who owns each integration.
5. Let the reconciliation job or a **Retry** button resend the record after the cause is fixed.

## Salesforce Connect errors

Salesforce owns these errors, because Salesforce makes the callout.

- Run **Validate and Sync** on the external data source after every change on the remote side.
- Writes from Apex through `Database.insertAsync()`, `updateAsync()`, or `deleteAsync()` run in a background queue. Check their result in `BackgroundOperation`.
- OData adapters have an hourly callout limit. Read the org's value from `HourlyODataCallout` in the REST API `limits` resource. Check current docs for the default, because the REST API guide shows only a sample org's value.
- Each page of OData results is one callout. Filter queries so results fit in one page, and cache data that seldom changes in Apex.
- The Integration Patterns guide names the free Salesforce Connect Validator for testing common queries against an OData producer.

## Sources

- Flow fault paths: https://trailhead.salesforce.com/content/learn/modules/flow-implementation-2/handle-flow-errors-with-fault-paths
- Publish Immediately behavior: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-considerations-decoupled-processes.html
- Platform event trigger error state and its email: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-subscribe-apex-email-notifications.html
- Outbound message delivery status: https://developer.salesforce.com/docs/platform/api/guide/sforce-api-om-outboundmessaging-setting-up.html
- Transaction finalizers, `BatchApexErrorEvent`, and Salesforce Connect writes from Apex: https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/salesforce_apex_developer_guide.pdf
- Salesforce Connect error handling: https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/integration_patterns_and_practices.pdf
- REST API `limits` resource and `HourlyODataCallout`: https://developer.salesforce.com/docs/platform/api-rest/guide/resources-limits.html
