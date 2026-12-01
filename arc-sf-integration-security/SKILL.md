---
name: arc-sf-integration-security
description: Decides how to harden a Salesforce integration after its pattern and auth are chosen. Covers the integration user and its least-privilege permission sets, login IP ranges, login hours, session settings, Private Connect, transport and message integrity including the WS-Security gap in Apex callouts, secret storage, which tools carry Shield-encrypted data, event bus encryption, and data classification. Use when asked to lock down an integration user, restrict where or when it logs in, meet a firewall, private network or WS-Security rule, store an API key or packaged secret, check whether Change Data Capture or Salesforce Connect works with encrypted fields, or classify integration data for GDPR, HIPAA or PCI. Not for OAuth flows, client apps, credential protocols, SSO or certificates (arc-sf-integration-auth), the pattern (arc-sf-integration-pattern), or alerts (arc-sf-integration-monitoring). Not for building (arc-salesforce-engineering, platform-permission-set-generate, platform-encryption-configure).
---

# Salesforce integration security

A secure integration user reaches only the data it needs, from known places, over a protected channel. Nobody can read its secrets back. This skill hardens each leg after `arc-sf-integration-pattern` and `arc-sf-integration-auth` have decided it. It records each control, the reason for it, and the skill that builds it. It writes no metadata and doesn't change the auth choices.

## Steps

1. **Collect the decided legs and ask what is open.** Read the pattern and auth decision records if they exist. If a leg has no OAuth flow or credential yet, stop and run `arc-sf-integration-auth` for that leg. For each leg, ask only the questions below that the request leaves open:
   - Which objects, fields, and records does the integration read or write?
   - Does the client call from fixed IP addresses? Does it run only in a fixed time window?
   - Does the remote side require mutual TLS, WS-Security, an IP allowlist, or a private network such as AWS?
   - Does the org have Shield Platform Encryption? Which moving fields are encrypted or regulated?
   - Where do secrets live today? Is the code in a managed package that installs in other orgs?

   Completion: every leg has a direction, a mechanism, a principal, and an answer or a stated assumption for each question.

2. **Classify the data that moves.** Read [references/data-classification.md](references/data-classification.md). Completion: every field that crosses the boundary has a sensitivity level, its compliance categories or none, and a data owner. Every Restricted or Mission Critical field lists the controls it triggers.

3. **Harden each integration user.** Read [references/integration-user.md](references/integration-user.md) for the licence, profile, object, field, and record access rules. Completion: each integration has its own user with a named licence and profile. Its permission sets list every object and field it touches with the access level. Any View All Data, Modify All Data, or View All Records grant has a one-line reason.

4. **Limit network and session.** Read [references/network-and-session.md](references/network-and-session.md). Completion: each inbound leg names its login IP ranges or the reason it has none. It also names login hours, the session settings, the app IP relaxation policy, the MFA position, and whether Private Connect applies.

5. **Secure each component's transport and messages.** Read [references/component-security.md](references/component-security.md). It has the per-component table, the transport options, and the WS-Security fallbacks. Completion: each component names its transport, its access control, and any integrity control. Each mutual TLS need is handed to `arc-sf-integration-auth`.

6. **Place every secret.** Read [references/secrets.md](references/secrets.md). Completion: every secret names its store, who can read it, and a rotation owner. No secret sits in code, a public custom setting, or protected metadata outside a managed package.

7. **Check encryption at rest.** When the org has Shield Platform Encryption, or a field is Restricted or regulated, read [references/encryption.md](references/encryption.md). Completion: every encrypted field that moves names a tool that can carry it. Every event channel that carries such a field has event bus encryption turned on.

8. **Check limits and write the record.** Compare every number with [references/limits.md](references/limits.md). Then write the record from [references/decision-record.md](references/decision-record.md). Completion: the record passes the check list at the end of that file, and the reply ends with the build list.

## Rules

- **Harden, don't re-decide.** Take the OAuth flow, app type, credential protocol, principal type, and certificates as `arc-sf-integration-auth` recorded them. If a hardening need changes one of them, such as mutual TLS, hand it back to that skill.
- **One integration, one user.** Never run an integration as a person or as a System Administrator.
- **Login IP ranges restrict access. Trusted IP ranges don't.** Network Access trusted ranges only skip the identity check at login.
- **Change Data Capture ignores sharing.** Every subscriber with object access gets every record's change event. Field-level security still strips fields.
- **Protected metadata protects only inside a managed package.** Outside one, it behaves as public.
- **Numbers come from [references/limits.md](references/limits.md) by `id`.** Write any other number as "check current docs".
- **Stay in lane.** Send event types, alerts, and notify-only transaction security policies to `arc-sf-integration-monitoring`. Decide here whether a policy may block, require MFA, or end the session, because that action changes access. Send regulatory intake and data residency to `arc-sf-integration-requirements`.
