# Integration user and least privilege

Read this at step 3. It covers the user behind each inbound leg and the run-as user for Client Credentials. It also covers the user an outbound message sends as and the users with callout principal access.

## Licence and profile

Pick the first row that matches.

| Integration needs | Licence | Profile | Notes |
|---|---|---|---|
| API access only, which covers REST, SOAP, Bulk API 2.0, GraphQL, and Pub/Sub API | Salesforce Integration | `Minimum Access - API Only Integrations` | The licence adds the Salesforce API Integration permission set licence. The profile turns on API Enabled and API Only User, and you can't turn API Only User off. The profile grants no object permissions, but its users still reach objects open to all users. Enterprise, Unlimited, Performance, and Developer editions include a limited number of these licences. Check **Company Information** for the count. |
| A permission set licence that the Integration licence can't hold, such as some industry cloud licences | Salesforce | A minimum-access custom profile with API Only User | Check current docs for the licence pairing before you buy. |
| A person must also sign in to the UI as this user | Separate the two. The person gets their own user. | | An API-only user can't open the UI, except once to register for MFA. |
| An older org shows `Salesforce API Only System Integrations` | Salesforce Integration | Move to `Minimum Access - API Only Integrations` | The older profile is deprecated and missing from new orgs. |

Give each integration its own user. One user per integration keeps permissions narrow, makes login history readable, and lets you freeze one integration without stopping the others.

## Object and field access

Grant every permission through permission sets or a permission set group, never through the profile.

| Grant | Rule |
|---|---|
| Object permissions | Only the objects the integration reads or writes. Grant Read, Create, Edit, or Delete separately. Delete only when the flow deletes. |
| Field-level security | Only the fields the flow moves. Restricted fields from [data-classification.md](data-classification.md) need a named reason. |
| View All Records and Modify All Records on an object | Only when the mechanism requires it. A Change Data Capture subscriber needs View All Records on each object it should receive, on a single-object channel and on a channel with several objects alike. Salesforce checks each object at delivery and drops the events the user lacks access to. |
| View All Data and Modify All Data | Avoid. A channel with several objects doesn't need View All Data. Grant View All Records per object instead. Only Change Data Capture on objects without View All Records, such as Task and Event, needs View All Data. Record the reason, and keep those objects on their own channel and subscriber when the other objects don't need the grant. |
| View All Users | Only for a Change Data Capture subscriber to User change events |
| Platform event objects | Create to publish. Read to subscribe. Event fields have no field-level security, so every subscriber sees every field. |
| Apex classes | Access only to the Apex REST or SOAP service classes the client calls |
| User External Credentials object | Needed for callouts by users on custom profiles or custom permission sets. Most standard profiles already have it. The level depends on the protocol, as Salesforce's permission table lists. |
| External Credential principal access | Only on the permission set for the users who make that callout. `arc-sf-integration-auth` names the principal. |
| Customize Application, Author Apex, Manage Users | Never for an integration user |

## Record access

| Mechanism | Who decides record access |
|---|---|
| REST, SOAP, GraphQL, or Bulk API 2.0 call-in | The integration user's role, organisation-wide defaults, and sharing rules. Set the object's default to Private when other users must not see every record. Then share only the records the integration needs. |
| Apex REST or SOAP service | Apex runs in system mode by default. Declare the class `with sharing` and run queries and DML in user mode, with `WITH USER_MODE` or `AccessLevel.USER_MODE`. The integration user's permissions then apply. |
| Change Data Capture | Sharing is ignored. Each subscriber gets change events for every record of the object, with fields stripped by field-level security. When a subscriber must not see some records, use a custom channel with a filter expression. Or publish a platform event that carries only the allowed records. |
| Platform event | No record sharing. Control who reads the event object, and keep restricted data out of the payload. |
| Outbound message | The message carries the fields chosen in its definition. Set **User to send as** to the integration user, not an administrator. Leave **Send Session ID** off unless the listener must call back. |

## Run-as and send-as users

- For Client Credentials, the run-as user that `arc-sf-integration-auth` chose is this integration user. Every token acts with its access and no more.
- For JWT Bearer, the `sub` user is this integration user, pre-authorized on the app through a permission set.
- A callout uses the principal access of the user whose transaction makes it. Grant principal access to every user who can start that callout, and to no one else.

## Sources

- Give integration users API only access: https://help.salesforce.com/s/articleView?id=platform.integration_user.htm&language=en_US&type=5
- Least-privilege API profile: https://help.salesforce.com/s/articleView?id=release-notes.rn_api_new_user_profile.htm&language=en_US&release=248&type=5
- Change Data Capture subscriber permissions: https://developer.salesforce.com/docs/platform/change-data-capture/guide/cdc-security-perms.html
- Change Data Capture field-level security: https://developer.salesforce.com/docs/platform/change-data-capture/guide/cdc-security-field.html
- Platform event permissions: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-considerations.html
- User external credentials permissions: https://help.salesforce.com/s/articleView?id=xcloud.nc_user_external_credentials_permissions.htm&type=5
- Enforce user mode in Apex: https://developer.salesforce.com/docs/atlas.en-us.apexcode.meta/apexcode/apex_classes_enforce_usermode.htm
- Outbound message security: https://developer.salesforce.com/docs/platform/api/guide/sforce-api-om-outboundmessaging-security.html
