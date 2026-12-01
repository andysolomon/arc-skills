# Decision record and build list

Write this record at the end of every run. It has one row per auth leg from step 1, with no leg left out and no leg listed twice.

## Template

```markdown
# Auth decision: <integration name>

Org: <My Domain host> · Date: <YYYY-MM-DD> · Assumptions: <anything not confirmed in step 1>

## Legs

| # | Leg | Direction | Principal | Choice | Why | Rejected (one line each) |
|---|---|---|---|---|---|---|
| 1 | <ERP reads Accounts> | inbound | <integration user> | Client Credentials through a local External Client App, run-as <user>, scopes `api` | <no person, a secret store is available, one identity> | JWT Bearer: no need for asymmetric keys. Username-password: blocked. |
| 2 | <Salesforce posts orders to billing API> | outbound | <shared service account> | Named Credential `Billing` with External Credential `Billing_OAuth`, OAuth 2.0 Client Credentials with Client Secret, Named Principal, access through the `Billing_Callout` permission set | <billing knows one account> | Per User: billing has no per-user accounts. |
| 3 | <Staff sign in with corporate identity provider> | SSO | <employees> | SAML, identity provider <Entra ID>, Salesforce as service provider, SP-initiated, Federation ID, JIT on | ... | Delegated authentication: an identity provider exists. |

## Certificates

| Certificate | Owner | Type | Used by | Expiry and rotation |
|---|---|---|---|---|

## Dates and limits relied on

| id (from limits.md) | value |
|---|---|

## Handed to arc-sf-integration-security

<integration-user hardening, IP and session policy, secret storage and rotation, encryption, and data classification items raised in this run>

## Build list

| # | Component | Skill to run next | Optional IaC |
|---|---|---|---|
```

## Build-list rows

Pick the row for each component the record names.

| Component | Skill to run next | Optional IaC (`alchemy-salesforce`) |
|---|---|---|
| External Client App or a kept Connected App, with its flows, scopes, permitted users, run-as user, and certificate upload | `integration-connectivity-connected-app-configure` | `Salesforce.ExternalClientApp` |
| JWT Bearer keypair, certificate, and a test token request | `arc-sf-jwt-bearer` | none |
| Named Credential, External Credential, and principals | `integration-connectivity-generate` | `Salesforce.NamedCredential`, `Salesforce.ExternalCredential`, `Salesforce.ExternalCredentialSecret` |
| Principal access and app access through permission sets | `arc-salesforce-engineering`, as permission set metadata | `Salesforce.ExternalCredentialPrincipalAccess`, `Salesforce.PermissionSetAssignment` |
| Remote Site Setting or CSP Trusted Site, only where no Named Credential covers the URL | `arc-salesforce-engineering` | `Salesforce.RemoteSiteSetting`, `Salesforce.CspTrustedSite` |
| Apex code: token exchange handler, JIT handler, registration handler, and callout code that uses `callout:` | `arc-salesforce-engineering` | none |
| SAML SSO settings, Auth. Providers, certificates in Certificate and Key Management, and mutual TLS setup | `arc-salesforce-engineering`, as metadata where a metadata type exists. Mutual TLS also needs a Support request. | none |
| Callout pattern, API choice, and event wiring | `arc-sf-integration-pattern` | none |
| Integration user, network, session, secrets, and encryption | `arc-sf-integration-security` (planned) | none |

Name `alchemy-salesforce` only for the resources in its column, and only as an alternative to the metadata path.
