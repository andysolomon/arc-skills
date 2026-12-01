# Concurrency and latency

Read this file at step 4 if users wait on the flow, if many users run it at once, or if inbound calls can run 20 seconds or longer. Every limit is cited by its `id` in [limits.md](limits.md).

## Long-running synchronous requests

| Fact | Detail |
|---|---|
| What the limit counts | Synchronous Apex transactions that run longer than 5 seconds at the same moment in one org. Examples are an `@AuraEnabled` method behind an LWC, a Visualforce action, an Apex REST service, and a synchronous trigger. |
| Cap | `long-running-sync-requests`. An org with 1,500 licenses gets 15. An org with 1,000 licenses or fewer gets 10. |
| What doesn't count | HTTP callout processing time. Asynchronous Apex, such as Queueable, Batch, and `@future` jobs. |
| What happens at the cap | Salesforce denies new long-running transactions until running ones finish. The user sees an error. |
| How to find the risk | Measure Apex time without callout time for the slowest synchronous actions. Multiply by the peak number of users who run them at once. |

Reduce the risk with these changes, in this order:

1. Shorten the Apex. Use selective SOQL filters on indexed fields, fewer queries, and bulk DML.
2. Move work that the user doesn't need to see to async Apex or a platform event.
3. Use a Continuation for a user-facing callout that takes seconds. The Apex Developer Guide says continuation requests aren't subject to the long-running limit. The app server hands the callout to a separate Continuation server and returns.

## Continuation

| Fact | Detail |
|---|---|
| Use for | A callout from an LWC or Visualforce page where the user waits and the remote system is slow |
| How it runs | The `@AuraEnabled(continuation=true)` Apex method returns a `Continuation`. Salesforce sends the callout and calls the callback method with the response. |
| Caps | `continuation-parallel-callouts`, `continuation-chained-callouts`, `continuation-timeout-max`, and `continuation-response-size` |
| Watch for | The response cap of `continuation-response-size` is smaller than `apex-callout-response-size-sync`. A large response needs a filtered endpoint or the async workaround in [mechanism-by-volume.md](mechanism-by-volume.md). |
| Not for | Callouts from triggers, batch jobs, or flows. Those are already asynchronous or need a different mechanism. |

## Inbound concurrency

| Fact | Detail |
|---|---|
| Limit | `api-concurrent-long-requests` caps inbound API calls that run 20 seconds or longer at the same moment. |
| Common causes | Large synchronous writes, Composite requests near `rest-composite-subrequests` that fire heavy automation, slow Apex REST services, and non-selective queries |
| Fixes | Move large writes to Bulk API 2.0. Split Composite requests. Make Apex REST services return quickly and hand slow work to async Apex. Have the client cap its own parallel calls. |
| Request timeout | One REST or SOAP call other than a query times out after `api-request-timeout`. One timeout covers a whole Composite request. |

## Throughput

Load grows with the number of transactions, the number of concurrent users, and the work in each request. Raise throughput with these techniques:

| Technique | Effect | Cost |
|---|---|---|
| Asynchronous processing | Fewer requests compete for the same synchronous resources | Each item takes longer to finish |
| Bulk DML, bulk SOQL, and bulk callouts | Fewer statements and calls per record | Code must handle collections |
| Composite or sObject Collections for related inbound writes | One API request instead of many | One timeout covers the whole request |
| Bulk API 2.0 for runs above `bulk-api-threshold-records` | Salesforce splits and parallelizes the work | Asynchronous results |
| Platform Cache for data that many requests read and few write | Fewer repeated queries and callouts | Cache invalidation logic |
| SOSL for text search across objects, SOQL for known fields | The right index for each query | Two query styles to maintain |

## Latency for users

| Technique | Why it helps |
|---|---|
| Selective filters on indexed fields | The query optimizer uses the index instead of a full scan |
| No filters on formula fields | Salesforce computes formula fields in real time, which slows the query |
| Equals filters instead of contains or negative filters | Negative filters, such as `!=`, are rarely selective |
| Lean, single-purpose reports and list views | Fewer rows and columns to compute |
| Simpler sharing on hot objects | Less sharing work on every query and save |
| LWC with Lightning Data Service and client-side sorting and filtering | Fewer server round trips |
