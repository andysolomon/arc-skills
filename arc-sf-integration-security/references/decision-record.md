# Decision record and build list

Read this at step 8. Fill every section. Write "none" instead of deleting a section. One record covers every leg from step 1.

## Template

```markdown
# Security decision: <integration name>

Org: <My Domain host> · Date: <YYYY-MM-DD> · Shield: <Platform Encryption yes or no, Event Monitoring yes or no>
Inputs: <pattern record, auth record, or "none, assumptions below">
Assumptions: <each answer you assumed rather than were told>

## Data that moves

| Object.Field | Direction | Sensitivity | Compliance | Owner | Controls triggered |
|---|---|---|---|---|---|
| <Contact.Birthdate> | <outbound> | <Restricted> | <HIPAA, GDPR> | <Data Protection group> | <FLS, Shield, event bus encryption> |

## Integration users

| Integration | User | Licence and profile | Permission sets | Broad grants and why |
|---|---|---|---|---|
| <ERP sync> | <erp.integration@...> | <Salesforce Integration, Minimum Access - API Only Integrations> | <ERP_Sync: Read Account, Read and Edit Order__c, FLS on 6 fields> | <none> |

## Network and session

| Leg | Login IP ranges | Login hours | Session settings | App IP relaxation | MFA | Private Connect |
|---|---|---|---|---|---|---|

## Components

| Component | Transport | Access control | Integrity | Handed to auth |
|---|---|---|---|---|

## Secrets

| Secret | Store | Readable by | Rotation owner and trigger |
|---|---|---|---|

## Encryption

| Field or channel | Tool | Compatible | Action |
|---|---|---|---|

## Limits relied on

| id (from limits.md) | value |
|---|---|

## Hand-offs

- arc-sf-integration-auth: <mutual TLS, certificate, or flow items raised here>
- arc-sf-integration-monitoring: <fields and users to watch, alerts to raise>
- Other decisions: <requirements, scale, or error-handling items noticed but not decided here>

## Build list

| # | Component | Skill to run next | Optional IaC |
|---|---|---|---|

## Open questions

- <question>. Blocks <section or build row>.
```

## Build-list rows

Pick the row for each component the record names. Confirm a sf-skills name exists in https://github.com/forcedotcom/sf-skills/tree/main/skills before you add one that isn't listed here.

| Component | Skill to run next | Optional IaC (`alchemy-salesforce`) |
|---|---|---|
| Permission sets and permission set groups for the integration user, including object, field, Apex class, and event access | `platform-permission-set-generate`, or `arc-salesforce-engineering` | none |
| Assign permission sets to the integration user | `dx-org-permission-set-assign`, or `arc-salesforce-engineering` | `Salesforce.PermissionSetAssignment` |
| External Credential principal access | `arc-salesforce-engineering`, as permission set metadata | `Salesforce.ExternalCredentialPrincipalAccess` |
| Organisation-wide defaults and sharing rules for the integration's records | `platform-sharing-owd-configure`, `platform-sharing-rules-generate` | none |
| Profile login IP ranges and login hours, and Session Settings | `arc-salesforce-engineering`, as `Profile` and `SecuritySettings` metadata | none |
| IP relaxation and session policy on the External Client App | `integration-connectivity-connected-app-configure` | `Salesforce.ExternalClientApp` |
| Private Connect connection | Setup by an admin, with the AWS team for the VPC side | none |
| Named Credential that uses a Private Connect outbound connection | `integration-connectivity-generate` | `Salesforce.NamedCredential` |
| Secret values on an External Credential principal | `integration-connectivity-generate` | `Salesforce.ExternalCredentialSecret` |
| Protected custom setting in a managed package | `platform-custom-setting-generate` | none |
| Protected custom metadata type in a managed package | `platform-custom-metadata-type-generate` | none |
| Shield Platform Encryption on fields, tenant secrets, and event bus encryption | `platform-encryption-configure` | none |
| Data classification values on fields | `arc-salesforce-engineering`, as `CustomField` metadata, or Data Classification Upload in Setup | none |
| Apex `Crypto` signing, user-mode queries, and a hand-built SOAP envelope | `arc-salesforce-engineering` | none |
| Mutual TLS and certificates | `arc-sf-integration-auth` | none |
| Alerts on sensitive fields and integration users | `arc-sf-integration-monitoring` | none |
| WS-Security gateway or reverse proxy | The middleware or remote team | none |

Name `alchemy-salesforce` only for the resources in its column, and only as an alternative to the metadata path.

## Check list

The record is complete when it passes these checks:

- Every leg from step 1 appears in the network table or the components table.
- Every moving field has a sensitivity level and an owner.
- Every integration has its own user. No user has a profile that grants objects.
- Every View All Data, Modify All Data, or View All Records grant has a reason.
- No leg uses trusted IP ranges as its only network control.
- Every secret has a store, a reader, and a rotation owner. None sits in code or in public or unpackaged protected metadata.
- Every encrypted field that moves names a compatible tool. Every event channel that carries one has event bus encryption.
- Every number cites an `id` from [limits.md](limits.md).
- The record changes no OAuth flow, app type, credential protocol, or certificate. Those appear only under hand-offs.
- No row says "TBD". Unknowns go under open questions.
