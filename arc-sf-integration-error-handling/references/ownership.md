# Who owns each failure

Read this file at step 2. Find the flow's pattern and mechanism, then copy its failure points into the decision record. The owner detects the error, retries it, and starts escalation.

The source is Salesforce's [Integration Patterns and Practices](https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/integration_patterns_and_practices.pdf) guide. Its examples name Workflow Rules, Process Builder, and CometD subscribers. The tables below use their current replacements.

## Owner by pattern and mechanism

| Pattern | Mechanism | Failure point | Owner | Why |
|---|---|---|---|---|
| Request and Reply | External Services action in a screen flow | Remote call and its reply | Salesforce flow | The user waits, and the flow sees the status code |
| Request and Reply | Apex callout from an LWC's Apex controller | Remote call and its reply | Salesforce Apex and the LWC | The user waits, and Apex sees the exception or status code |
| Fire and Forget | Queueable or `@future(callout=true)` callout | Initial invocation, such as a timeout before the acknowledgement | Salesforce Apex | Salesforce sees only the first call |
| Fire and Forget | Queueable or `@future(callout=true)` callout | Processing after the acknowledgement | Remote system | The work has moved to the remote system |
| Fire and Forget | Outbound message | Delivery | Salesforce, through built-in retry | Salesforce retries until the listener acknowledges |
| Fire and Forget | Outbound message | Processing after the acknowledgement | Remote system | The listener has accepted the message |
| Fire and Forget | Platform event to an external subscriber | Publish | Salesforce publisher | `EventBus.publish` returns an enqueue result, and a publish callback returns the final result |
| Fire and Forget | Platform event to an external subscriber | Delivery and processing | Remote subscriber | The subscriber queues, processes, and replays |
| Fire and Forget | Platform event to an Apex trigger or flow | Processing | Salesforce subscriber | The trigger or flow runs in Salesforce |
| Batch Data Synchronization | Change Data Capture to an external subscriber | Delivery, processing, gap events | Remote subscriber | Change events can't roll back, so the subscriber owns the rest |
| Batch Data Synchronization | ETL or middleware reading Salesforce | Read | ETL tool | It retries reads that failed for reasons other than infrastructure |
| Batch Data Synchronization | ETL or middleware writing through Bulk API 2.0, REST, or SOAP | Per-record write | ETL tool | The API returns a result per record |
| Batch Data Synchronization | Any, where the remote system is master | Remote side | Remote system | Its own practices apply |
| Remote Call-In | REST, SOAP, Bulk API 2.0, GraphQL, Apex REST, or Apex SOAP | Timeouts, retries, duplicates | Remote caller or its middleware | Salesforce only answers. REST and SOAP have no reliable-messaging protocol. |
| Remote Call-In | Platform event published by the remote system | Processing in Salesforce | Salesforce trigger or flow | The subscriber runs in Salesforce |
| UI Update from Data Changes | `lightning/empApi` in an LWC | Subscription errors and missed events | The LWC | Delivery to the page isn't guaranteed |
| Data Virtualization | Salesforce Connect | Query and write errors | Salesforce | Salesforce makes the callout |

## Middleware

When middleware sits between the systems, it owns the failure points on its side of the handoff. Give it these jobs:

- Queue messages while the target is down, and redeliver them in order.
- Retry with backoff and park messages that keep failing.
- Hold the transformation and orchestration that would otherwise run in Apex.
- Coordinate a transaction across several systems. Salesforce can't join an external transaction.

Salesforce still owns the errors it sees before middleware acknowledges a call.

## Questions this file settles

- A user is waiting. The Salesforce caller shows the error and commits nothing until success.
- No user is waiting, and the remote system acknowledged. The remote system owns everything after the acknowledgement.
- The remote system calls Salesforce. The remote system owns retries and duplicate prevention.
- The flow reads events. The subscriber owns replay, gap events, and catch-up.
