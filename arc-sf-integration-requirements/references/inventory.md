# Inventory systems and flows

Read this file at step 2. Fill the systems table, name the landscape type, then list the flows. Label each existing flow with the pattern it uses. A new flow gets "pattern to decide" and goes to `arc-sf-integration-pattern`.

## Systems table

| Column | What to record |
|---|---|
| System | The name the business uses |
| Runs on | A Salesforce org, another cloud service, or on premises |
| System of record for | Each entity this system owns, such as products or payments |
| Exposes | REST with an OpenAPI spec, REST without a spec, SOAP with a WSDL, OData, a Pub/Sub API client, or nothing |
| Can call out | Yes or no. Say whether it can reach Salesforce over the public internet. |
| Middleware in the path | The ESB, iPaaS, or ETL tool between this system and Salesforce, or none |

## Landscape type

| Type | Data starts in | What the landscape usually needs |
|---|---|---|
| Cloud to ground | Salesforce, and goes to on-premises systems | An endpoint in the DMZ, such as a reverse proxy or API gateway. Salesforce calls from the public internet unless a private link exists. An ESB often transforms and routes the messages. |
| Ground to cloud | On-premises systems, and goes to Salesforce | One middleware layer that makes the real-time calls into Salesforce, instead of each application calling on its own. ETL with Bulk API 2.0 for batch volume. Delta processing for any on-premises copy of Salesforce data. |
| Cloud to cloud | Another cloud service or another Salesforce org | Middleware or iPaaS for routing, transformation, and errors. Between orgs, the REST API, Pub/Sub API, or the Salesforce Connect cross-org adapter. |

[Private Connect](https://help.salesforce.com/apex/HTViewHelpDoc?id=sf.private_connect_considerations.htm&language=en_US) links a Hyperforce org to an AWS VPC over AWS PrivateLink, inbound and outbound. It is a paid license, and each license covers one connection in each direction. Record it when a remote system is reachable only on a private network.

## Flow table

| Column | What to record |
|---|---|
| Flow | A short name, such as "orders to ERP" |
| Source and target | One system each |
| Direction | Outbound when Salesforce sends or calls, inbound when the remote system sends or calls |
| Initiator and trigger | A Salesforce user action, a record change, a schedule, or a remote event |
| Response used | Yes when the initiator uses the reply before it continues |
| Existing mechanism | The callout, API, event, ETL job, or adapter that runs today, or "new" |
| Pattern | The label from the next table, or "pattern to decide" |

An initial load and the ongoing feed of the same data are two flows.

## Label an existing flow

The pattern names match [Integration Patterns and Practices](https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/integration_patterns_and_practices.pdf) and `arc-sf-integration-pattern`.

| Observed mechanism | Pattern label |
|---|---|
| Salesforce calls the remote system and uses the reply in the same transaction, such as an External Services action that stores a returned ID | Request and Reply |
| Salesforce sends and doesn't wait for the result, such as an async Apex callout, an outbound message, or a platform event that one known consumer acts on | Fire and Forget |
| An ETL tool or a scheduled job moves records in bulk | Batch Data Synchronization |
| The remote system calls a Salesforce API or an Apex REST or SOAP service | Remote Call-In |
| A remote change reaches an open Salesforce page through an event that an LWC subscribes to | UI Update from Data Changes |
| Remote records appear in Salesforce as external objects through Salesforce Connect | Data Virtualization |
| An event goes to several subscribers, or to subscribers the publisher doesn't know | Publish/Subscribe |

Break a tie with these rules:

- The initiator decides the direction. Salesforce starts outbound flows. The remote system starts Remote Call-In.
- If Salesforce uses the reply, the flow is Request and Reply. If it doesn't, the flow is Fire and Forget.
- Scheduled bulk movement is Batch Data Synchronization, whichever side runs the schedule.
- No copy in Salesforce is Data Virtualization.

## Retired or retiring mechanisms

Flag each one you find as a constraint in the record, with its replacement.

| Found in the landscape | Status | Replacement to record |
|---|---|---|
| Workflow Rules or Process Builder | Retired | Record-triggered Flow |
| PushTopic or generic streaming | Legacy. Salesforce adds no features, and Pub/Sub API doesn't support them. | Change Data Capture or platform events |
| CometD or EMP Connector as an external subscriber | Pub/Sub API replaces it for new subscribers | Pub/Sub API client |
| Salesforce to Salesforce | Salesforce is retiring it. Check current docs for the date. | REST API, Pub/Sub API, the Salesforce Connect cross-org adapter, or middleware |
| Username-password OAuth or SOAP `login()` | Off by default in newer orgs, and retiring. Connected Apps lose the username-password flow on February 20, 2027, per `oauth-username-password-retirement`. SOAP `login()` retires in Summer '27, per `soap-login-retirement`. | The flow that `arc-sf-integration-auth` picks |
| Standard-volume platform events | Retire in Summer '27, per `standard-volume-pe-retirement`. Pub/Sub API doesn't support them. | High-volume platform events |
| Salesforce Connect cross-org adapter that signs in with a password or legacy OAuth 2.0 | Support ended in Summer '26. Connections must move to named credentials by Spring '27. | Named Credential with an External Credential |
| Remote site setting with a secret in code or a custom setting | Superseded | Named Credential with an External Credential |
