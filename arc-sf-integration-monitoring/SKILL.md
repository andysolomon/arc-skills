---
name: arc-sf-integration-monitoring
description: Decides what to watch and alert on for a Salesforce integration. It maps each need to an Event Monitoring event type and its fields, then picks how the data arrives, as an Event Log File, an Event Log Object, a stored or streamed Real-Time Event, or a notify-only transaction security policy. It also covers Event Manager, lightning/logger, license and retention, and the alert or report to build. Use when asked how to report on API errors, slow inbound requests, Bulk API 2.0 job failures, callout failures, Salesforce Connect usage, or integration user logins, which event type holds a field, whether an event can be streamed, stored, or used in a policy, or how to get alerted about an integration. Not for the pattern or API (arc-sf-integration-pattern), OAuth and credentials (arc-sf-integration-auth), blocking threats or hardening the integration user (arc-sf-integration-security), retries and escalation inside a flow (arc-sf-integration-error-handling), or reading one debug log (platform-apex-logs-debug).
---

# Salesforce integration monitoring

Turn "tell us when this integration misbehaves" into one decision per monitoring need: the event type and fields that hold the signal, how the data arrives, the alert or report, and a build list. This skill observes. It writes no Apex, metadata, or exporter code, and it leaves blocking and hardening to `arc-sf-integration-security`.

## Steps

1. **Ask what decides each need.** Split the request into needs. A need has one signal on one component. For each need, ask only what the request leaves open:
   - What is the signal: errors, volume, latency, logins, or headroom against an allocation?
   - Which component: inbound REST, SOAP, Bulk API 2.0, or Apex REST, an outbound callout, a Salesforce Connect adapter, the event bus, or a custom Lightning web component?
   - How soon must someone know: within seconds, within the hour, or in a daily report? How far back must they look?
   - Who receives it, and where: email, in-app notification, a SIEM or BI tool, or a pager?
   - Does the org have Shield or the Event Monitoring add-on? Which integration user and External Client App identify the traffic?

   Completion: every need has a signal, a component, a freshness target, a history target, a recipient, and the license status, or a stated assumption for each.

2. **Map each need to an event type.** Read [references/event-types.md](references/event-types.md). Completion: each need names one EventType or real-time event, its Event Log Object if one exists, and the fields that answer it. No write-path need uses `ApiEvent`.

3. **Choose how the data arrives.** Read [references/delivery-modes.md](references/delivery-modes.md). Completion: each need names one mode that meets its freshness and history targets. The real-time matrix in that file allows the mode for that event.

4. **Design each alert and report.** Read [references/alerts-and-policies.md](references/alerts-and-policies.md). Completion: each alert names its trigger field, threshold, recipient, and channel. Each report names its query, schedule, and destination. Every policy action other than notify is marked for security.

5. **Fill gaps with instrumentation.** When no event type answers a need, read [references/instrumentation.md](references/instrumentation.md). When the need is page load time, read [references/ui-performance.md](references/ui-performance.md). Completion: every need from step 1 has a source, or a hand-off that creates one.

6. **Check license, retention, and limits.** Read [references/limits.md](references/limits.md). Completion: every delay, retention period, and limit in the record cites an `id`, and history beyond retention has an export plan.

7. **Write the decision record and build list.** Use the template in [references/decision-record.md](references/decision-record.md). Completion: the record passes the check at the bottom of that file, and the reply ends with the build list.

## Rules

- **ApiEvent sees queries only.** It records `query()`, `queryMore()`, and `count()`, never creates or updates. For slow or failed writes, use the `RestApi` event type and its `RUN_TIME`, or `ApexRestApi` for a custom endpoint, through a scheduled query.
- **Check the matrix before you promise a mode.** Not every real-time event streams, stores, and supports a policy. `ConcurLongRunApexErrEvent` streams only. `LogoutEvent` takes no policy.
- **Pub/Sub API for streaming subscribers.** Replace EMP Connector and new CometD clients.
- **Policies here notify.** A block, MFA, or end-session action goes to `arc-sf-integration-security` to confirm. A policy slower than `txn-policy-metering-timeout` blocks the user's action.
- **Event Monitoring is not a system of record.** Logs can have gaps and duplicates. Reconcile hourly files against daily files, and export what must outlive retention.
- **Filter on the integration's identity.** Use the integration user Id and the External Client App Id, and ask clients to send `X-SFDC-REQUEST-ID`.
- **Numbers come from [references/limits.md](references/limits.md) by `id`.** Retention values changed across releases, so never quote one from memory.
- **Stay in lane.** Send business-failure logging and retries to `arc-sf-integration-error-handling`, log-reader client apps to `arc-sf-integration-auth`, and usage sizing to `arc-sf-integration-scale`.
