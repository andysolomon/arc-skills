---
name: arc-sf-integration-auth
description: Decides how each side of a Salesforce integration proves who it is - the OAuth flow and External Client App for a system or app calling into Salesforce, the Named Credential and External Credential (protocol and principal type) for Salesforce calling out, SAML or OpenID Connect single sign-on roles, and certificates or mutual TLS. Use when asked which OAuth flow to use, how a system should authenticate to Salesforce or Salesforce to it, Connected App versus External Client App, a shared versus per-user credential for callouts, who is identity provider in an SSO setup, or whether mutual TLS is needed. Not for hardening once auth is chosen - integration user, IP and session limits, secrets, encryption (arc-sf-integration-security) - choosing the integration pattern or API (arc-sf-integration-pattern), or building and testing the pieces (integration-connectivity-connected-app-configure, integration-connectivity-generate, arc-sf-jwt-bearer).
---

# Salesforce integration auth

Every integration has one or more **auth legs**: a client calling into Salesforce, Salesforce calling out to a remote system, or a person signing in once across systems. For each leg this skill picks the mechanism a current org will accept, says why, and hands the build to the skill that makes it. It decides; it does not build, and it stops where hardening starts (integration-user permissions, network and session limits, where secrets are kept, encryption), which belongs to `arc-sf-integration-security`.

## Steps

1. **Split into legs and ask what decides them.** List every leg as inbound (something calls Salesforce), outbound (Salesforce calls something) or SSO (a person signs in). For each, get the answers that change the choice; ask only for what the request leaves open:
   - Who is the principal: a person at the keyboard, a dedicated integration user, a device, or nobody?
   - Where does the client run (server, browser, phone, CLI or device, scheduled job), and can it keep a client secret or a private key?
   - Outbound: does the remote system know one shared account, each Salesforce user separately, or nobody? Which protocol does it accept (OAuth 2.0, signed JWT, basic, AWS Signature V4, an API key in a header)?
   - SSO: is there a corporate identity provider, does it speak SAML or OpenID Connect, which side is identity provider, and must users be created on first login?
   - Is the app installed only in this org, or distributed to other orgs in a package? Does policy require mutual TLS?

   Completion: every leg has a direction, a principal, where the client runs, whether it can hold a secret or key, and (outbound) the remote side's access model and protocol; anything still unknown is written as an assumption.

2. **Decide each inbound leg.** Read [references/inbound-oauth.md](references/inbound-oauth.md) for any leg where something calls Salesforce: it holds the flow-by-client table, the External Client App versus Connected App rule, and the app policies this skill owns. Completion: each inbound leg names one OAuth flow, the app type, who may use the app (pre-authorized users or the run-as user), and its scopes, and no leg chooses username-password, user-agent or hybrid user-agent.

3. **Decide each outbound leg.** Read [references/outbound-credentials.md](references/outbound-credentials.md) for any leg where Salesforce calls out: it maps the remote access model to a principal type and the remote protocol to an External Credential protocol. Completion: each outbound leg names a Named Credential, its External Credential, the authentication protocol, the principal type, and the permission set that grants principal access.

4. **Decide each SSO leg.** Read [references/sso.md](references/sso.md) when a person signs in across systems, uses social login, or logs in through a branded page outside Salesforce. Completion: each SSO leg names the protocol, which side is identity provider and which is service provider, who starts the login, how the user is matched (Federation ID or username), and whether users are created on first login.

5. **Decide certificates.** Read [references/certificates.md](references/certificates.md) when any leg signs a JWT, acts as SAML identity provider, or needs mutual TLS. Completion: each certificate has an owner (Salesforce or the remote side), a type (self-signed or CA-signed), its use, and an expiry and rotation note.

6. **Check limits and dates.** Read [references/limits.md](references/limits.md). Completion: every number or date in the decision record comes from a row there, or is marked "check current docs".

7. **Write the decision record and build list.** Use the template in [references/decision-record.md](references/decision-record.md). Completion: every leg from step 1 appears once with its choice, the rejected options with one-line reasons, and a build-list row naming the skill to run next.

## Rules

- **No legacy flows in new work.** Username-password, user-agent and hybrid user-agent are blocked or being retired; replace them with Web Server + PKCE for people and Client Credentials or JWT Bearer for machines. When migrating an existing integration that uses one, say so and give the replacement.
- **External Client App by default.** New Connected Apps can't be created in a current org without a Support request; reach for one only when an existing Connected App is being kept.
- **JWT Bearer signs, it does not share a secret.** The client signs the JWT with its private key; the app holds the matching certificate; no client secret is sent.
- **Client Credentials always has a run-as user,** and tokens act with exactly that user's access.
- **Endpoints are the org's My Domain** (`https://<mydomain>.my.salesforce.com/services/oauth2/...`), not `login.salesforce.com`; Client Credentials rejects the generic login hosts.
- **Callouts authenticate through a Named Credential paired with an External Credential.** No endpoints or credentials in Apex; legacy Named Credentials are deprecated, so new work doesn't create them.
- **Name the next skill, don't build.** Hardening goes to `arc-sf-integration-security`; pattern and API choice to `arc-sf-integration-pattern`.
