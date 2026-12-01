# Decision record and build list

Write this at the end of every run. One row per auth leg from step 1; no leg left out, no leg twice.

## Template

```markdown
# Auth decision: <integration name>

Org: <My Domain host> · Date: <YYYY-MM-DD> · Assumptions: <anything not confirmed in step 1>

## Legs

| # | Leg | Direction | Principal | Choice | Why | Rejected (one line each) |
|---|---|---|---|---|---|---|
| 1 | <ERP reads Accounts> | inbound | <integration user> | Client Credentials via local External Client App, run-as <user>, scopes `api` | <no person; secret store available; one identity> | JWT Bearer: no need for asymmetric keys; username-password: blocked |
| 2 | <Salesforce posts orders to billing API> | outbound | <shared service account> | Named Credential `Billing` + External Credential `Billing_OAuth` (OAuth 2.0 Client Credentials with Client Secret), Named Principal, access via `Billing_Callout` permission set | <billing knows one account> | Per User: billing has no per-user accounts |
| 3 | <Staff sign in with corporate IdP> | SSO | <employees> | SAML, IdP = <Entra ID>, Salesforce = SP, SP-initiated, Federation ID, JIT on | ... | Delegated auth: IdP exists |

## Certificates

| Certificate | Owner | Type | Used by | Expires / rotation |
|---|---|---|---|---|

## Dates and limits relied on

| id (from limits.md) | value |
|---|---|

## Handed to arc-sf-integration-security

<integration-user hardening, IP and session policy, secret storage and rotation, encryption, data classification items raised in this run>

## Build list

| # | Component | Skill to run next | Optional IaC |
|---|---|---|---|
```

## Build-list rows

Pick the row for each component the record names.

| Component | Skill to run next | Optional IaC (`alchemy-salesforce`) |
|---|---|---|
| External Client App (or kept Connected App): flows, scopes, permitted users, run-as user, certificate upload | `integration-connectivity-connected-app-configure` | `Salesforce.ExternalClientApp` |
| JWT Bearer keypair, certificate, and a test token request | `arc-sf-jwt-bearer` | none |
| Named Credential, External Credential, principals | `integration-connectivity-generate` | `Salesforce.NamedCredential`, `Salesforce.ExternalCredential`, `Salesforce.ExternalCredentialSecret` |
| Principal access and app access through permission sets | `arc-salesforce-engineering` (permission set metadata) | `Salesforce.ExternalCredentialPrincipalAccess`, `Salesforce.PermissionSetAssignment` |
| Remote Site Setting or CSP Trusted Site (only where no Named Credential covers the URL) | `arc-salesforce-engineering` | `Salesforce.RemoteSiteSetting`, `Salesforce.CspTrustedSite` |
| Apex: token exchange handler, JIT handler, registration handler, callout code using `callout:` | `arc-salesforce-engineering` | none |
| SAML SSO settings, Auth. Providers, certificates in Certificate and Key Management, mutual TLS setup | `arc-salesforce-engineering` (as metadata where it exists; Support request for mutual TLS) | none |
| Callout pattern, API choice, event wiring | `arc-sf-integration-pattern` | none |
| Integration user, network, session, secrets, encryption | `arc-sf-integration-security` (planned) | none |

Name `alchemy-salesforce` only for the resources in its column, and only as an alternative to the metadata path.
