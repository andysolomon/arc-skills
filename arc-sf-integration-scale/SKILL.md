---
name: arc-sf-integration-scale
description: Sizes a Salesforce integration design for volume, latency, and concurrency, and plans large data loads, purges, and extracts. It checks each flow's records, payload, peak rate, and simultaneous users against platform limits, then keeps the chosen mechanism or switches it, such as a synchronous callout to a Continuation, REST to Bulk API 2.0, or a copy to Salesforce Connect. For millions of records it plans data skew fixes, sharing deferral, automation bypass, hard delete, and Bulk API 2.0 extracts. Use when asked whether a design will scale, how many users or records it can take, why an integration hits concurrency, timeout, or API limits, or how to load, purge, or extract millions of records. Not for choosing the pattern or API in the first place (arc-sf-integration-pattern). Not for retries, replay, and recovery (arc-sf-integration-error-handling) or alerts on usage (arc-sf-integration-monitoring). Not for writing the Apex, flows, or load scripts (arc-salesforce-engineering, platform-data-manage).
---

# Salesforce integration scale

Take an integration design and its numbers, and say whether each flow fits the platform at peak. For each flow the skill keeps the mechanism or names the switch, plans any large load, purge, or extract, and ends with a build list. It decides. It writes no Apex, Flow, or metadata.

## Steps

1. **Ask the sizing questions.** Take the flows and mechanisms from the `arc-sf-integration-pattern` record or from the user's design. If no mechanism exists yet, run `arc-sf-integration-pattern` first. For each flow, get or assume these answers:
   - How many records move per run, per day, and in the peak hour? How fast does the volume grow?
   - How wide is the payload: field count, long text areas, and files?
   - Does a user wait? What response time is acceptable? How fast does the remote system answer, typically and at worst?
   - How many users run the action at the same moment? How many licenses does the org have?
   - Is there a batch window, and does it overlap business hours?
   - For a load or purge, ask about the target objects. How many rows do they hold? What are the largest parent-to-child ratios and record counts per owner? What are the org-wide defaults and the role hierarchy depth? Which triggers and flows run, and is there a bypass switch?

   Ask only what the request leaves open. If the user wants an answer now, assume the missing figures and say so. Completion: every flow has a value or a stated assumption for each question that applies to it.

2. **Compute the figures.** Use the figures table in [references/mechanism-by-volume.md](references/mechanism-by-volume.md). Completion: each flow lists its records per run, requests per day, payload size, concurrent slow transactions, and event counts where they apply, each with the arithmetic shown.

3. **Keep or switch the mechanism.** Match each flow to the selector table in [references/mechanism-by-volume.md](references/mechanism-by-volume.md). If a figure crosses a limit, apply the switch rules in the same file. Completion: each flow has a verdict of keep or switch, names the figure that decided it, and states the trade-off. Each switch that changes the pattern is marked as a hand-off to `arc-sf-integration-pattern`.

4. **Check concurrency and latency.** If users wait on the flow or many users run it at once, read [references/concurrency-and-latency.md](references/concurrency-and-latency.md). Completion: each user-facing flow states the org's `long-running-sync-requests` value and its risk. Each slow callout either has a Continuation or a reason it needs none.

5. **Plan loads, purges, and extracts.** If a flow moves more than `bulk-api-threshold-records` records in a run, or a target object holds millions of rows, read [references/ldv-data-loads.md](references/ldv-data-loads.md). Completion: each load has before, during, and after steps that name the sharing approach, the bypass, the job design, and the catch-up job. Each purge names hard or soft delete. Each extract names the Bulk API 2.0 query settings.

6. **Check limits and write the record.** Compare every figure with [references/limits.md](references/limits.md). Then write the record from [references/decision-record.md](references/decision-record.md). Completion: the record passes the check at the bottom of that file, and the reply ends with the build list and the next skill to run.

## Rules

- **Size at peak.** Size each flow for its busiest hour and for next year's volume, not for today's average.
- **Bulk API 2.0 figures only.** Records per batch, manual PK chunking, and serial mode are Bulk API 1.0. If a user quotes them for Bulk API 2.0, correct the figure and give the Bulk API 2.0 limit.
- **Callout time is not long-running time.** Count only Apex time toward the 5 seconds of `long-running-sync-requests`.
- **Guidance is not a hard limit.** Present skew, role depth, and the 2,000-record threshold as Salesforce guidance, and say so.
- **Numbers come from [references/limits.md](references/limits.md) by `id`.** Write a limit that is not listed there as "check current docs".
- **Stay in lane.** Send pattern changes to `arc-sf-integration-pattern`. Send retries, replay, and resync to `arc-sf-integration-error-handling`. Send usage alerts to `arc-sf-integration-monitoring`. Send new permissions for the load user to `arc-sf-integration-security`.
