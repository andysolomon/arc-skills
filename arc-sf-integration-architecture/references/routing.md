# Routing

Read this at step 1 to choose which sibling skills run, and at step 6 to check for loop-backs.

## When each sibling runs

| Skill | Run when | Skip when |
|---|---|---|
| `arc-sf-integration-requirements` | The integration is new, or an existing landscape needs documenting or an audit. | The user supplied a requirements record with flows, owners, volumes, and constraints. |
| `arc-sf-integration-pattern` | Always. | Never. Every design needs a pattern and a mechanism per flow. |
| `arc-sf-integration-auth` | Any flow crosses a system boundary with a credential, a client app, single sign-on, or a certificate. | Every flow stays inside one org and uses no credential, which is rare. |
| `arc-sf-integration-security` | Regulated or Restricted data moves, an integration user exists, the integration is reachable from the internet, or encryption is in place. | The data is public and no integration user exists. |
| `arc-sf-integration-scale` | A flow moves more than about 2,000 records per run, runs often enough to approach a daily allocation, holds a synchronous call open for seconds, or includes a large load, purge, or extract. | Every flow is small and infrequent, and the pattern record's limits check shows wide headroom. |
| `arc-sf-integration-error-handling` | The integration runs in production. | The work is a one-time load that someone watches and can rerun. |
| `arc-sf-integration-monitoring` | The integration runs in production, has a service level, or the user asks for alerts or reports. | The work is a one-time load or a prototype. |

## Order

1. `arc-sf-integration-requirements`
2. `arc-sf-integration-pattern`
3. `arc-sf-integration-auth`
4. `arc-sf-integration-security`
5. `arc-sf-integration-scale`
6. `arc-sf-integration-error-handling`
7. `arc-sf-integration-monitoring`

Security runs before scale because a security decision can rule out a mechanism. Error handling runs after scale because retries and replay depend on the final volumes.

## Loop-back triggers

A new mechanism can change the credential, the principal, the integration user's permissions, the transport, the volumes, the retries, and the alerts. So after `arc-sf-integration-pattern` changes a flow's mechanism, rerun auth and security for that flow, then every later skill that ran for it. The skill that asked for the change confirms its own record against the new mechanism instead of rerunning.

| Trigger | Go back to | Then rerun for that flow |
|---|---|---|
| Scale switches a flow's mechanism, for example a synchronous callout to Bulk API 2.0 or to a platform event. | `arc-sf-integration-pattern` for that flow | auth, security, error-handling, and monitoring. Scale confirms its record. |
| Security rules out a tool, for example Salesforce Connect for encrypted fields. | `arc-sf-integration-pattern` for that flow | auth, scale, error-handling, and monitoring. Security confirms its record. |
| Security needs a different credential setup, for example mutual TLS or a separate integration user. | `arc-sf-integration-auth` for that leg | Security confirms its record against the new credential. Monitoring reruns when the principal or the integration user changes. |
| Error handling needs a mechanism the pattern did not choose, for example replay that only an event channel gives. | `arc-sf-integration-pattern` for that flow | auth, security, scale, and monitoring. Error handling confirms its record. |
| Any skill finds a requirement missing or contradictory. | `arc-sf-integration-requirements` | every skill after it, for the affected flows |

Stop after two loops on the same flow. Write the conflict as an open question for the user instead.
