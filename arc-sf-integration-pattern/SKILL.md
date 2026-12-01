---
name: arc-sf-integration-pattern
description: Decides how Salesforce and another system talk. It picks the integration pattern (Request and Reply, Fire and Forget, Batch Data Synchronization, Remote Call-In, UI Update from Data Changes, Data Virtualization, Publish/Subscribe), the mechanism that implements it (External Services, Apex callout, platform event, outbound message, Change Data Capture, Salesforce Connect, or an inbound REST, SOAP, Bulk API 2.0, Composite, GraphQL, Pub/Sub API or Apex service), what the other system must support, a limits check, and the components to build. Use when asked how to integrate Salesforce with an ERP, HR, billing or other system, which pattern or API fits, whether Salesforce calls out or the other system calls in, or whether a design fits governor and API limits. Not for OAuth flows, client apps, credentials or certificates (arc-sf-integration-auth), hardening the integration user, network or secrets (arc-sf-integration-security), or building the design (arc-salesforce-engineering, sf-skills integration plugin).
---

# Salesforce integration pattern

Turn an integration request into one decision per data flow: the pattern, the Salesforce mechanism, what the remote system must support, the limits it must fit, and a build list that names the skill to run for each component. This skill decides. It writes no Apex, Flow, or metadata.

## Steps

1. **Ask the scoping questions.** Split the request into flows. A flow has one direction and one trigger, so an initial load plus an ongoing feed is two flows. For each flow, get or assume the answers to these questions:
   - Who starts the flow: a Salesforce user, a record change, a schedule, or the remote system?
   - Does the caller need the remote result before it continues, or is an acknowledgement enough?
   - How many records move per run, how many runs happen per day, and what is the peak per hour?
   - Must the data live in Salesforce for sharing, automation, full reporting, or offline use, or can it stay in the remote system?
   - What does the remote system expose or run? The options are REST with an OpenAPI spec, REST without a spec, SOAP with a WSDL, OData, a Pub/Sub API client, no inbound interface, or no outbound calls.
   - Must the build be declarative, or are Apex developers available?
   - Is middleware or an ETL tool available?
   - Must an open Salesforce page refresh when the data changes?

   Ask only what the prompt leaves open. If the user wants an answer now, assume the missing answers and say so. Completion: every flow has an answer or a stated assumption for each question.

2. **Pick the pattern.** Use the selector table and the tie-breakers in [references/patterns.md](references/patterns.md). Completion: each flow names one pattern and gives a one-sentence reason tied to the step 1 answers.

3. **Pick the mechanism.** Take the mechanism marked Best for the pattern in [references/patterns.md](references/patterns.md) unless a step 1 answer rules it out. For an outbound flow, read [references/outbound-options.md](references/outbound-options.md). For an inbound API or an event subscriber, read [references/salesforce-apis.md](references/salesforce-apis.md). Completion: each flow names one mechanism, its fit, and one runner-up with the reason it lost.

4. **Check the remote system.** Compare each requirement in the "What the remote system must support" table in [references/patterns.md](references/patterns.md) with what the remote system has. Completion: each requirement is marked met, unknown, or not met. Each unknown becomes an open question. Each unmet requirement names its fallback from [references/limit-workarounds.md](references/limit-workarounds.md).

5. **Check limits.** Estimate these figures for the design: callouts per transaction, response size, call duration, records per request, API requests per day, and events delivered per day. Compare each figure with [references/limits.md](references/limits.md). For an inbound flow, run the API budget in [references/salesforce-apis.md](references/salesforce-apis.md). If a figure exceeds a limit, switch to the option in [references/limit-workarounds.md](references/limit-workarounds.md) and name the trade-off. Completion: every relevant limit is cited by `id` with its value and the design's figure, and every exceeded limit has a workaround.

6. **List the components.** Take the Salesforce-side and remote-side components for each mechanism from [references/solution-components.md](references/solution-components.md). Completion: every component names its build skill or the remote team, and every credential or client app is flagged for `arc-sf-integration-auth`.

7. **Write the decision record and build list.** Use the template in [references/decision-record.md](references/decision-record.md). Completion: the record passes the check at the bottom of that file, and the reply ends with the build list and the next skill to run.

## Rules

- **Decide, don't survey.** Give one pattern and one mechanism per flow. Mention the runner-up once.
- **Current platform only.** Use record-triggered Flow, not Workflow Rules or Process Builder. Use Pub/Sub API for new external subscribers, not CometD or EMP Connector. Use CDC or platform events, not PushTopic or generic streaming. Use high-volume platform events, not standard-volume ones, which retire in Summer '27. Use a Named Credential with an External Credential, not a remote site setting with a stored secret. Use My Domain URLs, not `login.salesforce.com`. Inbound clients never use username-password OAuth or SOAP `login()`. `arc-sf-integration-auth` chooses the OAuth flow. If a user's plan names a retired option, replace it and say why.
- **Outbound messages fire only on create and update.** Send deletes as CDC delete events or as a platform event published on delete.
- **The 200-record cap applies per SOAP call or per REST sObject Collections request.** It is not a REST API-wide rule. Above about 2,000 records per run, use Bulk API 2.0.
- **Callouts come before DML in a transaction.** Otherwise, move the callout to async Apex.
- **Numbers come from [references/limits.md](references/limits.md) by `id`.** Write a limit that is not listed there as "check current docs". Never quote it from memory.
- **Stay in lane.** Send auth protocols, client apps, and certificates to `arc-sf-integration-auth`. Send integration-user hardening, network, encryption, and data classification to `arc-sf-integration-security`. Send retry, replay, and escalation design to `arc-sf-integration-error-handling`. Send volume and concurrency sizing to `arc-sf-integration-scale`. Send alerts and Event Monitoring to `arc-sf-integration-monitoring`.
