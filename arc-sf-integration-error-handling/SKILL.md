---
name: arc-sf-integration-error-handling
description: Plans error handling for a Salesforce integration.
disable-model-invocation: true
---

# Salesforce integration error handling

Give each flow an error design. It lists where the flow can fail, who owns each failure, and how the owner retries without creating duplicates. It also says how the flow catches up after downtime and who hears about a failure that retries can't fix. This skill decides. It writes no Apex, Flow, or metadata.

**Not for:** choosing the pattern or API (`arc-sf-integration-pattern`), sizing throughput or large loads (`arc-sf-integration-scale`), alerts, dashboards or Event Monitoring (`arc-sf-integration-monitoring`), or writing the handler code (`arc-salesforce-engineering`, sf-skills integration plugin).

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Ask the failure questions.** Take the pattern and mechanism per flow from an `arc-sf-integration-pattern` record. If no record exists, ask for them. Then get or assume these answers per flow:
   - Is a user waiting for the result, or does the work run in the background?
   - Must every message arrive, and how late can it arrive?
   - What is the longest planned or unplanned downtime of each side?
   - Which system is master for the record, and which key does each side store for the other?
   - Is middleware or a message queue available?
   - Who must hear about a failure that retries can't fix?

   Completion: every flow has a pattern, a mechanism, and an answer or a stated assumption for each question.

2. **Name the owner of each failure point.** Read [references/ownership.md](references/ownership.md). Split each flow into its failure points, such as the initial call, delivery, remote processing, a read, or a write. Completion: each failure point names one owner, which is the Salesforce caller, the remote system, or middleware, with a one-line reason.

3. **Design the retry.** Read [references/retry.md](references/retry.md). Use the built-in retry when the mechanism has one. Add a custom retry only when the quality-of-service answer from step 1 demands it. Completion: each failure point says built-in or custom retry, the attempt cap and backoff, and which errors it retries and which it doesn't. Every cap cites a limit `id`.

4. **Make every retry safe.** Read [references/idempotency-and-recovery.md](references/idempotency-and-recovery.md). Completion: every write that can repeat names its key and its operation, upsert or check before create. Every Request and Reply flow commits only after a success reply.

5. **Plan recovery after downtime.** Compare each downtime from step 1 with the retention window the flow relies on. For an event subscriber, read [references/replay-and-gaps.md](references/replay-and-gaps.md). For a longer outage, add the reconciliation job from [references/idempotency-and-recovery.md](references/idempotency-and-recovery.md). Completion: each flow states the window it relies on by limit `id`, the downtime it survives, and its reconciliation job or "none needed".

6. **Define escalation.** Read [references/escalation.md](references/escalation.md). Completion: each failure point names where the error is shown or logged, who is told, and what happens when retries run out.

7. **Write the decision record and build list.** Use the template in [references/decision-record.md](references/decision-record.md). Check every number against [references/limits.md](references/limits.md). Completion: the record passes the check at the bottom of the template, and the reply ends with the build list and the next skill to run.

## Rules

- **The owner follows the pattern and the failure point.** Salesforce owns the errors it can see before handoff. The remote system owns everything after it accepts the work.
- **Retry transient errors only.** Fix a validation, permission, or data error before you resubmit it. Never resubmit it unchanged.
- **Every retried write is idempotent.** Key it on an External ID or a unique message ID.
- **Callout before DML, commit after success.** Apex can't call out after DML or other pending work in the same transaction.
- **Current platform only.** New event subscribers use Pub/Sub API. Handle CometD error codes only for existing clients. Use record-triggered Flow, not Workflow Rules or Process Builder. New inbound clients use OAuth, not SOAP `login()`, so `arc-sf-integration-auth` owns session-expiry fixes.
- **Numbers come from [references/limits.md](references/limits.md) by `id`.** Write any other limit as "check current docs".
- **Stay in lane.** Send pattern changes to `arc-sf-integration-pattern`, throughput and load sizing to `arc-sf-integration-scale`, and alerts and dashboards to `arc-sf-integration-monitoring`.
