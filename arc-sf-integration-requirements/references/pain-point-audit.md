# Pain-point audit of an existing landscape

Read this file at step 7, when an existing integration causes a symptom or the user asks for an audit.

A constraint stops an integration from meeting a requirement, such as a design that needs more than `apex-callouts-per-transaction` callouts in one transaction. Record constraints in [constraints.md](constraints.md). A pain point is a component whose defect or behavior harms the integration, such as an Apex class with wrong mapping logic that sends bad orders to the ERP. Record pain points here.

## Trace the direction and the verb

1. Classify the symptom as access, data quality, or unexpected records.
2. Name the system and the object where the symptom shows.
3. List every component that writes to that object, in the faulty direction, with the faulty verb. The verb is create, update, delete, or grant access.
4. Treat only those components as suspects. Rule out every other component with a one-line reason.

A component that reads, validates, or displays data can't cause a data-quality or unexpected-record symptom.

## Symptoms

The access rows follow [Comparing Security Models](https://developer.salesforce.com/docs/atlas.en-us.securityImplGuide.meta/securityImplGuide/users_sharing_vs_obj_level_perms.htm) and [Data Access in Salesforce](https://developer.salesforce.com/docs/platform/salesforce-record-access-under-the-hood/guide/uth-intro.html).

| Symptom | Check first | Not the cause | Fix with |
|---|---|---|---|
| Users edit records that nobody shared with them | The object's org-wide default, where `Public Read/Write` lets every user with object access edit every record. The Modify All object permission and the Modify All Data user permission in profiles, permission sets, and permission set groups. | Field-level security, page layouts | `platform-sharing-owd-configure` for the default. `platform-permission-set-generate` or `arc-salesforce-engineering` for permissions. |
| Users see records of an object they may use but shouldn't see those records | The org-wide default, the role hierarchy, sharing rules, and the View All and View All Data permissions | Object permissions, which set access to the object, not to its records | `platform-sharing-owd-configure`, `platform-sharing-rules-generate` |
| Users see an object they shouldn't see at all | The object's Read permission in profiles, permission sets, and permission set groups | Org-wide defaults and sharing rules, which control records, not objects | `platform-permission-set-generate` or `arc-salesforce-engineering` |
| An external app changes profiles, permission sets, or sharing settings through the API | What the app's integration user may change | The users who received the access | `arc-sf-integration-security` for least privilege |
| Records carry invalid or incomplete values | Every inbound writer of the object, such as an AppExchange integration app, a record-triggered flow that writes remote data, an inbound API client, or an Apex service | Validation rules, page layouts, and record types, which block or present data but never write it | `arc-salesforce-engineering` for Salesforce-side writers. The remote team for remote writers. |
| Records appear in a remote system that shouldn't exist | Only the Salesforce components that create records in that remote system | Inbound services, update-only jobs, and UI subscribers | `arc-salesforce-engineering` |
| Data arrives late, twice, or not at all | The flow's resilience requirement and its retry and replay design | Components on other flows | `arc-sf-integration-error-handling` |

Record the fix owner in the build list. This skill names the fix and builds nothing.
