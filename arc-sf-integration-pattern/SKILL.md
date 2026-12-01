---
name: arc-sf-integration-pattern
description: Decides how Salesforce and another system talk - the integration pattern (Request and Reply, Fire and Forget, Batch Data Synchronization, Remote Call-In, UI Update from Data Changes, Data Virtualization, Publish/Subscribe), the mechanism that implements it (External Services, Apex callout, platform event, outbound message, Change Data Capture, Salesforce Connect, or an inbound REST, SOAP, Bulk API 2.0, Composite, GraphQL, Pub/Sub API or Apex service), what the other system must support, a limits check and the components to build. Use when asked how to integrate Salesforce with an ERP, HR, billing or other system, which pattern or API fits, whether Salesforce calls out or the other system calls in, or whether a design fits governor and API limits. Not for OAuth flows, client apps, credentials or certificates (arc-sf-integration-auth), hardening the integration user, network or secrets (arc-sf-integration-security), or building the design (arc-salesforce-engineering, sf-skills integration plugin).
---

# Salesforce integration pattern

Turn an integration request into one decision per data flow: the pattern, the Salesforce mechanism, what the remote system must support, the limits it must fit, and a build list that names the skill to run for each component. This skill decides; it writes no Apex, Flow or metadata.

## Steps

1. **Ask the questions that matter.** Split the request into flows (one direction and trigger each; an initial load plus an ongoing feed is two flows). For each, get or assume:
   - Who starts it: a Salesforce user, a record change, a schedule, or the remote system?
   - Does the caller need the remote result before continuing, or is an acknowledgement enough?
   - Records per run, runs per day, peak per hour.
   - Must the data live in Salesforce (sharing, automation, full reporting, offline), or may it stay remote?
   - What the remote system exposes or can run: REST with an OpenAPI spec, REST without one, SOAP/WSDL, OData, a Pub/Sub API client, nothing inbound, nothing outbound.
   - Declarative only, or Apex developers available? Middleware or ETL available?
   - Is a Salesforce page open that must refresh on change?

   Ask only what the prompt leaves open; when the user wants an answer now, assume and say so. Completion: every flow has each question answered or listed as an assumption.

2. **Pick the pattern** from [references/patterns.md](references/patterns.md) (selector and tie-breakers). Completion: each flow names one pattern and a one-sentence reason tied to step 1's answers.

3. **Pick the mechanism.** Take the Best-fit mechanism for the pattern in [references/patterns.md](references/patterns.md) unless a step 1 answer rules it out. For outbound choices read [references/outbound-options.md](references/outbound-options.md); for inbound APIs and event subscribers read [references/salesforce-apis.md](references/salesforce-apis.md). Completion: each flow names one mechanism, its fit, and one runner-up with the reason it lost.

4. **Check the remote system.** Compare the "What the remote system must support" table in [references/patterns.md](references/patterns.md) with what the remote system has. Completion: each requirement is marked met, unknown (becomes an open question), or not met with the fallback from [references/limit-workarounds.md](references/limit-workarounds.md).

5. **Check limits.** Estimate the design's figures (callouts per transaction, response size, call duration, records per request, API requests per day, events delivered per day) and compare each with [references/limits.md](references/limits.md). For inbound flows run the API budget in [references/salesforce-apis.md](references/salesforce-apis.md). When a figure exceeds a limit, switch per [references/limit-workarounds.md](references/limit-workarounds.md) and name the trade-off. Completion: every relevant limit is cited by `id` with its value and the design's figure, and every exceeded one has a workaround.

6. **List the components** from [references/solution-components.md](references/solution-components.md), Salesforce side and remote side. Completion: every component has a build skill (or the remote team) next to it, and every credential or client app is flagged for `arc-sf-integration-auth`.

7. **Write the decision record and build list** with [references/decision-record.md](references/decision-record.md). Completion: the record passes the check at the bottom of that file, and the reply ends with the build list and the next skill to run.

## Rules

- **Decide, don't survey.** One pattern and one mechanism per flow; mention the runner-up once.
- **Current platform only.** Record-triggered Flow, not Workflow Rules or Process Builder. Pub/Sub API for new external subscribers, not CometD or EMP Connector. CDC or platform events, not PushTopic or generic streaming. High-volume platform events, not standard-volume (retiring Summer '27). Named Credential with an External Credential, not a remote site setting with a stored secret. My Domain URLs, not `login.salesforce.com`. Inbound clients never use username-password OAuth or SOAP `login()`; the flow choice is `arc-sf-integration-auth`'s. When a user's plan names a retired option, replace it and say why.
- **Outbound messages fire on create and update only.** Deletes go out as CDC delete events or a platform event published on delete.
- **"200 records" is per SOAP call or REST sObject Collections request,** not a REST API rule; above about 2,000 records per run, use Bulk API 2.0.
- **Callouts come before DML** in a transaction, or move to async Apex.
- **Numbers come from [references/limits.md](references/limits.md) by `id`.** A limit not listed there is written "check current docs", never quoted from memory.
- **Stay in lane.** Auth protocols, client apps and certificates go to `arc-sf-integration-auth`; integration-user hardening, network, encryption and data classification go to `arc-sf-integration-security`; retry and escalation design, throughput scaling and monitoring are noted under hand-offs, not decided here.
