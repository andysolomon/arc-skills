# Replay, gap events, and overflow events

Read this file at step 5 when a flow subscribes to platform events or Change Data Capture. The subscriber owns replay. Salesforce keeps high-volume platform events and change events for `event-retention-hours`.

## Replay from a stored replay ID

| Subscriber | How it resumes | Store |
|---|---|---|
| Pub/Sub API client | Calls `Subscribe` with the `CUSTOM` replay preset and the stored replay ID | The replay ID of the last processed event or the last keepalive message, whichever came later. Store it as bytes, because replay IDs are opaque. |
| Pub/Sub API managed subscription | Calls `ManagedSubscribe` with the subscription's name. Salesforce stores each committed replay ID. | Nothing on the client. Commit after each processed batch, empty batches included. Managed subscriptions are still Beta in the current Pub/Sub API guide. |
| CometD client, existing integrations only | Subscribes with the stored replay ID | The replay ID of the last processed event |
| Apex trigger or flow | Salesforce tracks the position for you | Nothing. You can resume a suspended trigger from the earliest retained event or from the tip, but not from a chosen replay ID. |
| LWC through `lightning/empApi` | Resubscribes after `onError` | Nothing. Load current data when the page reconnects, because delivery to the page isn't guaranteed. |

Rules for every external subscriber:

- Write the replay ID only after the event's work commits. A crash then replays the event instead of skipping it.
- Process each event idempotently, because replay can deliver an event twice.
- Never compute a replay ID from another one. Replay IDs aren't contiguous.
- On a dropped connection, call `Subscribe` again with backoff, starting from the stored replay ID.

## When the stored replay ID is invalid

`Subscribe` fails with an `INVALID_ARGUMENT` replay ID validation error when the stored ID is outside the retention window. A stream reset also invalidates stored IDs. A stream reset follows a sandbox refresh, an org migration, or an instance refresh.

| Situation | Action |
|---|---|
| Downtime was shorter than `event-retention-hours`, but the ID failed validation | Resubscribe with `EARLIEST`. Process every retained event idempotently. |
| Downtime was longer than `event-retention-hours`, or the stream reset | Resubscribe with `LATEST`. Then run the reconciliation job in [idempotency-and-recovery.md](idempotency-and-recovery.md) for the outage period. |

A replay with `EARLIEST` redelivers up to three days of events. Each delivery to an API subscriber counts toward `event-delivery-per-24h`.

## Gap events

Change Data Capture sends a gap event instead of a change event when it can't build the change event. Causes include these conditions:

- The change event exceeds `cdc-gap-event-size`.
- Some field type conversions of custom fields run.
- An internal error stops the change event.
- A change is applied straight to the database, outside an application server transaction. Archiving activities is one example.

A gap event has a `changeType` of `GAP_CREATE`, `GAP_UPDATE`, `GAP_DELETE`, or `GAP_UNDELETE`. It carries record IDs in the `recordIds` header and no field values. Several gap events can merge into one with many IDs.

Handle a gap event with these steps:

1. Mark each record in `recordIds` as dirty, as of the gap event's `commitTimestamp`.
2. Ignore later change events for a dirty record until it is reconciled.
3. Read the full record from Salesforce through the REST API, and save it.
4. Clear the dirty flag. Process later change events as normal.

## Overflow events

One transaction with more than `cdc-overflow-threshold` changes produces change events for the first changes and one overflow event per entity for the rest. A create, delete, or undelete counts as one change. In an update, each changed field counts as one. An overflow event has `changeType` `GAP_OVERFLOW` and an empty record ID, so it names no records.

Handle an overflow event with these steps:

1. Commit the change events already buffered.
2. Stop processing, and store the overflow event's replay ID.
3. Read all records of that entity from Salesforce and overwrite your copy. Use a Bulk API 2.0 query for large objects. Reconcile deletes against the current record set.
4. Resubscribe from the stored replay ID, and process the later change events idempotently.

## Transaction-based replication

A change event's `transactionKey` and `sequenceNumber` group the changes of one Salesforce transaction. Buffer events by `transactionKey`. Commit the buffer as one write when the key changes. A subscriber that stops mid-transaction then never leaves half a transaction applied.

## Legacy CometD error codes

Use this table only for an existing CometD client. Move new subscribers to Pub/Sub API.

| Error | Channel and advice | Client action |
|---|---|---|
| `401::Authentication invalid` | `/meta/connect`, `reconnect` is `none` | Reauthenticate, then reconnect |
| `403::Handshake denied` with a nested 401 in `ext` | `/meta/handshake` | Reauthenticate, then handshake again |
| `403::Unknown client` | `reconnect` is `handshake` | Handshake, then resubscribe in the handshake listener |
| `403::Handshake denied` with another reason in `ext.sfdc.failureReason` | `/meta/handshake` | Read the reason. Fix the API version, reduce clients, or retry later when the simultaneous-connection limit was hit. |

## Sources

- Gap events: https://developer.salesforce.com/docs/platform/change-data-capture/guide/cdc-other-events-gap.html
- Overflow events: https://developer.salesforce.com/docs/platform/change-data-capture/guide/cdc-other-events-overflow.html
- Transaction-based replication: https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/salesforce_change_data_capture.pdf
- Event retention: https://developer.salesforce.com/docs/platform/pub-sub-api/guide/event-message-durability.html
- Stream resets: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-api-considerations.html
- Resuming a suspended trigger: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-get-subscribers-apex.html
- Pub/Sub API `Subscribe` and replay presets: https://developer.salesforce.com/docs/platform/pub-sub-api/references/methods/subscribe-rpc.html
- Pub/Sub API retries after an error: https://developer.salesforce.com/docs/platform/pub-sub-api/guide/retry-rpc-calls.html
- Pub/Sub API managed event subscriptions: https://developer.salesforce.com/docs/platform/pub-sub-api/guide/managed-sub.html
- Streaming API error handling for CometD clients: https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/api_streaming.pdf
