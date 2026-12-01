# Large data volumes: loads, purges, and extracts

Read this file at step 5 if a flow loads, deletes, or extracts more than `bulk-api-threshold-records` records in a run, or if target objects hold millions of rows. Every limit is cited by its `id` in [limits.md](limits.md). The source for most rules is Salesforce's [Best Practices for Deployments with Large Data Volumes](https://developer.salesforce.com/docs/platform/salesforce-large-data-volumes-bp/guide/ldv-deployments-introduction.html) and the [Bulk API 2.0 Developer Guide](https://developer.salesforce.com/docs/platform/api-asynch/guide/bulk-api-2-0.html).

## Thresholds that break at scale

| Factor | Threshold | Symptom | Fix |
|---|---|---|---|
| Parent skew | `data-skew-children-per-parent` | Slow queries, reports, and sandbox copies. Lock errors when many children under one parent change at once. | Spread children across more parents. For contacts without real accounts, create several placeholder accounts and distribute the contacts. |
| Ownership skew | `ownership-skew-records-per-owner` | Long sharing recalculation when the owner changes role or group | Spread ownership. If one user must own the records, give that user no role, or a role at the top of the hierarchy in its own branch. |
| Lookup skew | Many children point at one lookup record | Saving a child locks the lookup parent | Review the data model. Load children sorted by the lookup value. |
| Role hierarchy depth | `role-hierarchy-depth` | Costly sharing recalculation after role changes | Design roles around record access, not the org chart. Merge roles that grant the same access. |
| Sharing rules | `sharing-rules-per-object` | Long recalculation after each rule change | Use fewer rules. Add rules one at a time after a load. |
| Soft-deleted rows | Rows in the Recycle Bin for `recycle-bin-retention` | Queries still scan the deleted rows | Hard delete large purges. Empty the Recycle Bin after a soft delete. |

## Before a load

1. **Measure.** Record row counts per object, growth per month, the largest parent-to-child ratios, and the owners with the most records.
2. **Fix skew.** Redistribute children and owners until no ratio passes the thresholds above.
3. **Plan sharing.** For an initial load, set the target objects' org-wide default to **Public Read/Write** if policy allows, and set the final default after the load. Otherwise, ask Salesforce Customer Support to enable deferred sharing calculation. Then an admin suspends group membership and sharing rule calculation before the load.
4. **Order the data.** Load users into roles first. Then load records with their owners. Then create public groups and queues. Add sharing rules last, one at a time, and let each finish.
5. **Bypass automation.** Add a bypass switch that every trigger and record-triggered flow checks first. Use a hierarchy custom setting or a custom permission assigned only to the load user. Turn off validation rules, assignment rules, and duplicate rules that the load doesn't need. Plan a Batch Apex job to do afterwards what the skipped automation would have done.
6. **Prepare the files.** Key every row on an External ID and use upsert so a rerun creates no duplicates. Send only changed fields in a delta load. Sort rows by parent ID so that children of one parent land in the same job. Keep each upload at or under `bulk-v2-upload-size`.
7. **Rehearse.** Run the full load in a full sandbox and time it against the window. Production timing can differ.

## During the load

- Use Bulk API 2.0 ingest jobs. They run only in parallel, so ordering by parent is the only lock control the client has.
- Avoid operations that the Bulk API 2.0 guide lists as lock-heavy while the load runs: creating users, changing owners on records with private sharing, changing user roles, and changing territory hierarchies.
- Close each job within `bulk-v2-ingest-job-open-max`. Watch jobs in **Setup > Bulk Data Load Jobs** or poll job status.
- Download failed and unprocessed rows within `bulk-v2-results-retention`, fix them, and resubmit them as a new job.
- If a job times out, split it into smaller jobs and check triggers and flows that the bypass missed.
- Authenticate once per load, not once per record. Request gzip compression.

## After the load

1. Turn the bypass switch off and turn the skipped automation back on.
2. Run the Batch Apex job that replaces the skipped automation.
3. Resume group membership calculation, then sharing rule calculation, then run a full sharing recalculation.
4. Set the final org-wide defaults and add sharing rules one at a time.
5. Reconcile row counts against the source.

## Purge

| Situation | Approach |
|---|---|
| `hard-delete-threshold` or more records | A Bulk API 2.0 job with the `hardDelete` operation. Deleted rows skip the Recycle Bin. The **Bulk API Hard Delete** permission is off by default, an admin grants it, and the user needs a Salesforce license. |
| Records with many children | Delete the children first |
| Smaller deletes | A Bulk API 2.0 `delete` job. Rows stay in the Recycle Bin for `recycle-bin-retention`, so empty it when the purge is done. |
| Volume keeps growing | Archive old rows to an external store and show them through Salesforce Connect, or keep a summary in Salesforce |

## Extract

| Need | Approach |
|---|---|
| Full extract of a large object | A Bulk API 2.0 query job. It applies PK chunking itself on objects that support it. The job info field `isPkChunkingSupported` shows support. |
| Keep chunking on | Leave `LIMIT` and `ORDER BY` out of the SOQL. Both turn PK chunking off and make timeouts more likely. |
| Large result sets | Page with the `locator` and `maxRecords` parameters, or download result sets in parallel. One result set is at most `bulk-v2-query-result-file-size`. |
| Deleted rows too | Use the `queryAll` operation |
| Daily volume | Stay under `bulk-v2-query-jobs-per-24h` and `bulk-v2-query-results-per-24h`. Download results within `bulk-v2-results-retention`. |
| Ongoing deltas | Query by `SystemModstamp` since the last run, or subscribe to CDC and keep the bulk query for resync |
| Legacy Bulk API 1.0 client | PK chunking is a request header that the client sets, with a chunk size of `bulk-v1-pk-chunk-size`. Move the client to Bulk API 2.0 when it next changes. |
