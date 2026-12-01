---
name: arc-sf-integration-auth
description: Decides how each side of a Salesforce integration proves who it is. Covers the OAuth flow and External Client App for a system or app that calls into Salesforce, the Named Credential and External Credential with its protocol and principal type for Salesforce callouts, SAML or OpenID Connect single sign-on roles, and certificates or mutual TLS. Use when asked which OAuth flow to use, how a system should authenticate to Salesforce or Salesforce to it, Connected App versus External Client App, a shared versus per-user credential for callouts, who is identity provider in an SSO setup, or whether mutual TLS is needed. Not for hardening once auth is chosen, such as the integration user, IP and session limits, secrets, or encryption (arc-sf-integration-security). Not for choosing the integration pattern or API (arc-sf-integration-pattern). Not for building and testing the pieces (integration-connectivity-connected-app-configure, integration-connectivity-generate, arc-sf-jwt-bearer).
---

# Salesforce integration auth

Every integration has one or more **auth legs**: a client calling into Salesforce, Salesforce calling out to a remote system, or a person signing in once across systems. For each leg the skill picks the mechanism a current org accepts, says why, and names the skill that builds it.

## Steps

1. **Split into legs and ask what decides them.** List every leg as inbound when something calls Salesforce, outbound when Salesforce calls something, or SSO when a person signs in. For each leg, ask only the questions below that the request leaves open:
   - Who is the principal: a person at the keyboard, a dedicated integration user, a device, or nobody?
   - Where does the client run: a server, a browser, a phone, a CLI or device, or a scheduled job? Can it keep a client secret or a private key?
   - For an outbound leg, does the remote system know one shared account, each Salesforce user separately, or nobody? Which protocol does it accept: OAuth 2.0, a signed JWT, Basic, AWS Signature Version 4, or an API key in a header?
   - For an SSO leg, is there a corporate identity provider, and does it speak SAML or OpenID Connect? Which side is identity provider? Must users be created on first login?
   - Is the app installed only in this org, or distributed to other orgs in a package? Does policy require mutual TLS?

   Completion: every leg has a direction, a principal, a place the client runs, and whether the client can hold a secret or key. Every outbound leg also has the remote side's access model and protocol. Anything still unknown appears as an assumption.

2. **Decide each inbound leg.** For each leg where something calls Salesforce, read [references/inbound-oauth.md](references/inbound-oauth.md). It holds the flow-by-client table, the rule for External Client App versus Connected App, and the app policies this skill owns. Completion: each inbound leg names one OAuth flow, the app type, its scopes, and who may use the app, either pre-authorized users or the run-as user. No leg chooses username-password, user-agent, or hybrid user-agent.

3. **Decide each outbound leg.** For each leg where Salesforce calls out, read [references/outbound-credentials.md](references/outbound-credentials.md). It maps the remote access model to a principal type and the remote protocol to an External Credential protocol. Completion: each outbound leg names a Named Credential, its External Credential, the authentication protocol, the principal type, and the permission set that grants principal access.

4. **Decide each SSO leg.** When a person signs in across systems, uses social login, or logs in through a branded page outside Salesforce, read [references/sso.md](references/sso.md). Completion: each SSO leg names the protocol, the identity provider side, the service provider side, and who starts the login. It also says how the user is matched, by Federation ID or username, and whether users are created on first login.

5. **Decide certificates.** When any leg signs a JWT, acts as SAML identity provider, or needs mutual TLS, read [references/certificates.md](references/certificates.md). Completion: each certificate names its owner, its type, its use, and an expiry and rotation note. The owner is Salesforce or the remote side. The type is self-signed or CA-signed.

6. **Check limits and dates.** Read [references/limits.md](references/limits.md). Completion: every number or date in the decision record comes from a row in that table or carries the note "check current docs".

7. **Write the decision record and build list.** Write the record from the template in [references/decision-record.md](references/decision-record.md). Completion: every leg from step 1 appears once. Each leg has its choice, the rejected options with a one-line reason each, and a build-list row that names the skill to run next.

## Rules

- **No legacy flows in new work.** Salesforce blocks or is retiring username-password, user-agent, and hybrid user-agent. Replace them with the Web Server flow with PKCE for people, and with Client Credentials or JWT Bearer for machines. When an existing integration uses one of these flows, say so and give the replacement.
- **External Client App by default.** A current org can't create a new Connected App without a Support request. Use a Connected App only when you keep an existing one.
- **JWT Bearer signs instead of sharing a secret.** The client signs the JWT with its private key. The app holds the matching certificate. The client sends no client secret.
- **Client Credentials always has a run-as user.** Its tokens act with that user's access and no more.
- **Endpoints are on the org's My Domain.** Send token and authorize requests to `https://<mydomain>.my.salesforce.com/services/oauth2/...`, not `login.salesforce.com`. Client Credentials rejects the generic login hosts.
- **Callouts authenticate through a Named Credential paired with an External Credential.** Keep endpoints and credentials out of Apex. Legacy Named Credentials are deprecated, so new work does not create them.
- **Name the next skill instead of building.** Hardening goes to `arc-sf-integration-security`. Hardening covers integration-user permissions, network and session limits, secret storage, and encryption. Pattern and API choice go to `arc-sf-integration-pattern`.
