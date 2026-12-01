# Decision record and build list

Read this file at step 6. Fill every section. Write "none" instead of deleting a section. One record covers the whole request. Repeat the flow block for each flow.

```markdown
# Scale decision for Salesforce and <remote system>, <business purpose>

## Inputs
- Source of the mechanism: <arc-sf-integration-pattern record | the user's existing design>
- Org: <edition, number of licenses, add-ons such as extra API calls, events, or CDC objects>
- Assumptions: <each figure you assumed rather than were told>

## Flow <n>: <short name>
- Mechanism in: <mechanism the pattern skill or the user chose>
- Figures, each as figure, this design's value, limit id, and limit value:
  - <records per run>: <value> against <limit-id> <limit value>, <OK | exceeded>
  - <concurrent slow transactions>: <value> against long-running-sync-requests <value for this org>, <OK | at risk>
- Verdict: <keep | switch to <mechanism>> because <the figure that decided it>
- Trade-off accepted: <one line> or none
- Pattern change: <yes, hand back to arc-sf-integration-pattern because <reason> | no>

## Load, purge, and extract plan
- Operation: <initial load | delta load | purge | extract>, <rows>, <window>
- Skew found: <parent, owner, or lookup with counts> or none
- Sharing: <Public Read/Write during load, then <final default> | deferred sharing calculation through Support | no change>
- Automation bypass: <switch type, what it skips, the Batch Apex job that catches up>
- Job design: <Bulk API 2.0 operation, External ID, sort key, rows per job, number of jobs>
- After the load: <steps from ldv-data-loads.md in order>

## Build list
| # | Component | Where | Build with | Notes |
|---|---|---|---|---|
| 1 | <Bulk API 2.0 load job and failed-row handling> | <middleware or remote> | <remote team | platform-data-manage for a one-off sf CLI load> | <External ID, sort key> |
| 2 | <component> | <Salesforce, remote, or middleware> | <skill or team> | <notes> |

## Hand-offs
- arc-sf-integration-pattern: <mechanism switches that change the pattern> or none
- arc-sf-integration-error-handling: <retry, replay, and resync paths the switch needs> or none
- arc-sf-integration-monitoring: <usage figures to alert on, such as API requests, event deliveries, and Bulk API 2.0 jobs> or none
- arc-sf-integration-security: <permissions the load user gains, such as Bulk API Hard Delete> or none

## Open questions
- <question>. Blocks <flow n | build row m>.
```

## Build-list rows

Pick the row for each component the record names.

| Component | Build with |
|---|---|
| Bypass switch as a hierarchy custom setting | `platform-custom-setting-generate`, then `arc-salesforce-engineering` for the checks in triggers and flows |
| Continuation method, LWC, async Apex, Batch Apex catch-up job | `arc-salesforce-engineering` |
| Org-wide default change for the load window | `platform-sharing-owd-configure` |
| Sharing rules added after the load | `platform-sharing-rules-generate` |
| Flattened role hierarchy | `platform-role-hierarchy-apply` |
| Permission set for the load user, including Bulk API Hard Delete | `platform-permission-set-generate`, or `alchemy-salesforce` `Salesforce.PermissionSetAssignment` for the assignment |
| One-off load, purge, or export through the sf CLI | `platform-data-manage` |
| Recurring Bulk API 2.0 job in middleware or a remote system | The remote or middleware team |
| Platform event definition and publisher | `integration-connectivity-generate` |
| CDC channel, enrichment, and filters | `integration-eventing-cdc-configure` |
| Salesforce Connect data source and credential | `integration-connectivity-generate`, or `platform-salesforce-connect-adapter-generate` for a custom adapter |
| Deferred sharing calculation | A Salesforce Customer Support case |
| Client app and OAuth flow for a load or extract client | `arc-sf-integration-auth`, then `integration-connectivity-connected-app-configure` |

The record is complete when it passes these checks:

- Every flow has a verdict of keep or switch, and names the figure that decided it.
- Every limit line cites an `id` from [limits.md](limits.md) with its value. The record quotes no platform limit from memory.
- Every Bulk API figure is a Bulk API 2.0 figure, unless the record names a Bulk API 1.0 client.
- Every load plan names its sharing approach, its bypass, and its after-load steps.
- Every build row names a build skill, a team, a Support case, or `alchemy-salesforce` for a resource that it manages.
- No row says "TBD". Unknowns go under Open questions.
