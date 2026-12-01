---
name: arc-sf-integration-architecture
description: Designs a whole Salesforce integration by running the arc-sf-integration decision skills in order and joining their results into one design document. It runs requirements, then pattern, then auth, then security, scale, error-handling, and monitoring as the integration needs them. It goes back to an earlier skill when a later one changes its answer, and it merges every build list into one. Use when asked to design, architect, plan, or review a Salesforce integration end to end, or when one request spans several of those decisions, such as connecting Salesforce to an ERP with auth, volumes, and failure handling. Not for a single decision, such as only the OAuth flow or only the pattern (run that sibling skill directly). Not for building the design (arc-salesforce-engineering, the sf-skills integration plugin, arc-sf-jwt-bearer).
---

# Salesforce integration architecture

Run the decision skills for one integration in the right order and keep their answers consistent. Each sibling skill owns its decision, its tables, and its limits. This skill decides only which siblings run, in what order, and when to go back. It ends with one design document and one build list.

## Steps

1. **Plan the run.** List the systems and flows in one line each. Read [references/routing.md](references/routing.md) and choose which sibling skills run. Completion: every sibling is marked "run" or "skip", and each skip has a one-line reason from the routing table.

2. **Run `arc-sf-integration-requirements`.** Skip this step only if the user supplied a requirements record. Completion: the requirements record exists and passes the check in that skill's decision record.

3. **Run `arc-sf-integration-pattern`** on the requirements record. Completion: every flow has one pattern, one mechanism, a limits check, and a components list.

4. **Run `arc-sf-integration-auth`** for every credential and client app that the pattern record flags. Completion: every auth leg has a decision, and every flagged component has a matching leg.

5. **Run the follow-on skills** in this order: `arc-sf-integration-security`, `arc-sf-integration-scale`, `arc-sf-integration-error-handling`, `arc-sf-integration-monitoring`. Give each skill the requirements record and the pattern record. Follow each skill's own steps. Completion: each skill marked "run" in step 1 has written its decision record.

6. **Reconcile.** Check every decision record against the loop-back triggers in [references/routing.md](references/routing.md). If a later skill changes a mechanism, rerun `arc-sf-integration-pattern` for that flow, then auth and security for that flow, then every later skill that ran for it. Merge the build lists. Completion: no flow has two mechanisms, every build row names one owner skill, and no row appears twice.

7. **Write the design document.** Use the template in [references/design-document.md](references/design-document.md). If the user wants a page, build it with `arc-html-response`. Completion: the document passes the check at the bottom of the template.

8. **Hand off.** Name the first build skill to run and the order of the build rows. Completion: the reply ends with the merged build list and the next skill to run.

## Rules

- **Delegate every decision.** Use the sibling skill's tables and limits. Don't restate them here or decide from memory.
- **Run in order.** Requirements come before pattern, and pattern comes before auth and the follow-on skills, because each skill reads the records before it.
- **Go back when an answer changes.** A later skill can change an earlier decision. Rerun the earlier skill for that flow and update the records that depend on it.
- **Skip with a reason.** A sibling is skipped only with a reason from the routing table.
- **Numbers come from the siblings' `references/limits.md` tables by `id`.**
- **One owner per build row.** When two skills list the same component, keep one row and name both needs in its notes.
