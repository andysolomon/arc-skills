---
name: arc-sf-integration-requirements
description: Captures the requirements for a Salesforce integration before design. It inventories systems and flows and labels each existing flow with its pattern, writes functional and measurable non-functional requirements per flow, records system and process constraints with fallbacks, captures growth, regulatory, and data-residency needs, and audits an existing landscape for the component that causes a symptom. Its record is the input to the pattern, security, and scale skills. Use when asked to gather integration requirements, map or label an existing integration landscape, list what constrains an integration, plan for acquisitions, GDPR, or data residency, or find which integration component causes bad data, unexpected records, or leaked access. Not for choosing a new flow's pattern or mechanism (arc-sf-integration-pattern), auth (arc-sf-integration-auth), hardening or data classification (arc-sf-integration-security), sizing loads (arc-sf-integration-scale), or building a fix (arc-salesforce-engineering).
---

# Salesforce integration requirements

Turn a business need or an existing landscape into one requirements record. The record lists the systems and every flow with its direction and trigger. It says what each flow must do and how well, as measurable targets. It names the constraints that rule options out and the regulatory needs. The pattern, security, and scale skills take this record as input. This skill decides no pattern for a new flow and builds nothing.

## Steps

1. **Ask the intake questions.** Get or assume an answer to each question the request leaves open:
   - Which systems take part, where does each run, and which system owns each entity, such as products, prices, orders, or payments?
   - What is the operating model: how many Salesforce orgs, how much autonomy each business unit has, and who owns each entity's data?
   - Is there middleware or an ETL tool, and is the current integration point to point?
   - Which personal, health, or payment data moves, and in which countries do the people and the operations sit?
   - Is this a new integration, an existing landscape to document, or an existing integration with a symptom?

   If the user wants an answer now, assume the missing answers and say so. Completion: every question has an answer or a stated assumption.

2. **Inventory systems and flows.** Read [references/inventory.md](references/inventory.md). Split the work into flows. A flow has one source, one target, one direction, and one trigger. Label each existing flow with the pattern it already uses. Mark each new flow "pattern to decide". Completion: every system appears in the systems table, every flow has a direction and a trigger, and every retired mechanism found is flagged for replacement.

3. **Write the functional requirements.** Read [references/requirements.md](references/requirements.md). Write each one as "actor can outcome when trigger". Completion: every flow has at least one functional requirement, and each requirement belongs to exactly one flow.

4. **Write the non-functional requirements.** Use the dimension table in [references/requirements.md](references/requirements.md). Give each value a number and a unit, or a named regime. Completion: every flow has a value or a stated assumption for frequency, volume, latency, resilience, security and compliance, and retention. No value reads only "real time", "fast", or "secure".

5. **Record the constraints.** Read [references/constraints.md](references/constraints.md) for the constraint types and fallbacks. Check each remote system against [references/pattern-constraints.md](references/pattern-constraints.md). Compare each volume and frequency figure with [references/limits.md](references/limits.md). Completion: each constraint names its type, the options it rules out, and a fallback. Each platform figure cites a limit `id`, and each unknown remote capability is an open question.

6. **Capture growth and regulation.** If the company plans to expand or acquire, moves regulated data, or operates in more than one country, read [references/growth-and-regulation.md](references/growth-and-regulation.md). Completion: each regulation names its jurisdiction, the data and flows it touches, and its integration effect. The residency answer names the option and why the options before it fail. Each legal interpretation still missing is an open question for legal.

7. **Audit pain points.** If an existing integration shows a symptom, or the user asks for an audit, read [references/pain-point-audit.md](references/pain-point-audit.md). Completion: each symptom names its class, the direction and verb of the faulty data, and the suspect components. It also names the components ruled out with a reason, the first check, and the skill that fixes it.

8. **Write the requirements record and hand-off.** Use the template in [references/decision-record.md](references/decision-record.md). Completion: the record passes the check at the bottom of that file, and the reply ends with the build list and the next skill to run.

## Rules

- **Requirements, not design.** Don't pick a pattern or mechanism for a new flow. Send the record to `arc-sf-integration-pattern`. Label existing flows only.
- **Measurable or assumed.** A non-functional requirement carries a number and a unit tied to one flow. When the user gives none, write an assumption and list it.
- **Name the system of record.** Every entity that moves has one owner. Two owners for one entity is an open question, not a requirement.
- **Flag retired mechanisms.** Workflow Rules, Process Builder, PushTopic, Salesforce to Salesforce, and username-password OAuth in an existing landscape become constraints with their replacement.
- **Residency starts with Hyperforce.** Consider the Hyperforce region and the EU Operating Zone before a separate org. Mainland China needs a separate org that Alibaba Cloud operates, and legal approves what crosses the border.
- **Numbers come from [references/limits.md](references/limits.md) by `id`.** Write a limit that is not listed as "check current docs".
- **Stay in lane.** Field classification and least privilege go to `arc-sf-integration-security`. Load sizing goes to `arc-sf-integration-scale`. Retry and recovery targets go to `arc-sf-integration-error-handling`. Alert thresholds go to `arc-sf-integration-monitoring`.
