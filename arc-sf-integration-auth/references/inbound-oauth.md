# Inbound: OAuth flow and app

Read this for every leg where a system, app, device, or person's client calls Salesforce APIs. Dates and numbers are in [limits.md](limits.md).

## Flow by client

Pick the first row that matches. All token and authorize requests go to the org's My Domain.

| Client | Flow | What the client holds | Notes |
|---|---|---|---|
| Web app on a server that acts for a signed-in person | Web Server flow with PKCE | Client secret kept on the server, and a PKCE verifier | Returns a refresh token if the `refresh_token` scope is granted. |
| Mobile, desktop, or single-page app that acts for a person and cannot keep a secret | Web Server flow with PKCE, no secret | PKCE verifier only | Clear **Require secret for Web Server flow** on this app. Mobile SDK uses this flow. Never use user-agent. |
| Server or scheduled job with no person, one fixed identity, and secret storage | Client Credentials | Client ID and secret | Needs a run-as user on the app, and every call acts as that user. Works on the My Domain host only. Issues no refresh token. |
| Server or job with no person that prefers a private key over a shared secret, or must act as different named users | JWT Bearer | Private key. The app holds the certificate. | The client signs the JWT with RS256 and sends no secret. `iss` is the client ID and `sub` is the username. `aud` is `https://login.salesforce.com`, `https://test.salesforce.com`, or the Experience Cloud site URL, not the My Domain. Needs prior approval. An admin pre-authorizes users through a permission set. Issues no refresh token, so the client mints a new JWT. The sf CLI uses this flow in CI. |
| Device or CLI with no usable browser | Device | Client ID | Works only through a local External Client App with no other OAuth flow enabled. Its callback URL must be `https://localhost`, a custom URL scheme, the My Domain, a custom domain, or a Salesforce domain. Salesforce refuses the flow for Connected Apps and packaged External Client Apps. |
| Microservices that already hold tokens from a central external identity provider | Token Exchange | The external token | An Apex class that extends `Auth.Oauth2TokenExchangeHandler` validates the token and maps it to a Salesforce user. |
| App that already holds a SAML assertion from a prior SSO | SAML Bearer Assertion | The assertion | The app's certificate validates the assertion. |
| Branded customer or partner login inside an off-platform app, on Experience Cloud | Authorization Code and Credentials, for headless identity | Client ID. The login form posts the credentials. | Covers headless login, registration, and passwordless login. See [sso.md](sso.md). |

### Never for new work

| Flow | Status | Use instead |
|---|---|---|
| Username-password | Blocked by default in orgs created since Summer '23. Retired for Connected Apps on the `oauth-username-password-retirement` date. External Client Apps don't offer it. | Client Credentials or JWT Bearer for machines. Web Server flow with PKCE for people. |
| User-agent, hybrid user-agent | Blocked in orgs created in Winter '27 or later. Retired everywhere on the `oauth-user-agent-retirement` date. Exposes the token to the browser. | Web Server flow or hybrid web server flow, with PKCE. |

When an existing integration uses one of these flows, put the migration in the decision record as its own leg.

### Client Credentials or JWT Bearer?

Both flows are server-to-server with no person. Choose Client Credentials when one fixed integration identity is enough and the team can store a secret. Choose JWT Bearer in any of these cases:

- Policy prefers asymmetric keys, so no shared secret crosses the wire.
- One client must act as more than one Salesforce user.
- The tooling expects JWT Bearer, as the sf CLI does in CI.

Either flow uses a dedicated integration user as its identity. Hardening that user belongs to `arc-sf-integration-security`.

## App type

| Situation | App |
|---|---|
| New inbound integration used in this org | External Client App, distribution state Local |
| Same app must install in other orgs | External Client App, Packaged, shipped in a managed package |
| An existing Connected App works and isn't being replaced | Keep the Connected App. A new Connected App needs a Support request. Salesforce restricted Connected App creation from Spring '26, and existing Connected Apps keep working. |
| Device flow | Local External Client App only, as the flow table above says |

Salesforce creates new apps of either kind with PKCE required for code flows. New apps also rotate refresh tokens and expire an unused one after `refresh-token-idle-ttl-new-apps`. If a client reuses a rotated refresh token, Salesforce revokes the current refresh token and its access tokens. The client must store the new token on every refresh.

## Policies this skill decides

| Policy | Decide |
|---|---|
| Flows enabled | Only the flow chosen above. Use one app per integration. |
| Scopes | The fewest that work. Use `api` for REST and SOAP data, `refresh_token` only when a person-facing flow needs offline access, and `openid` for OpenID Connect sign-in. Add any other scope only by name. |
| Permitted users | For JWT Bearer and for any integration, set **Admin approved users are pre-authorized** and grant access through a permission set. Use self-authorize only for person-facing apps open to all users. |
| Run-as user | For Client Credentials, the dedicated integration user. |
| Refresh token policy | Person-facing apps rotate refresh tokens and expire unused ones. Machine flows have no refresh token. |

IP relaxation, session timeout, high-assurance session, and the integration user's licence and permissions go to `arc-sf-integration-security`.

## Sources

- OAuth flows overview: https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_flows.htm&type=5
- Block authorization flows: https://help.salesforce.com/s/articleView?id=sf.remoteaccess_disable_username_password_flow.htm&type=5
- User-agent retirement: https://help.salesforce.com/s/articleView?id=release-notes.rn_security_oauth_useragent.htm&release=264&type=5
- Username-password retirement: https://help.salesforce.com/s/articleView?id=005461279&language=en_US
- Device flow restriction: https://help.salesforce.com/s/articleView?id=005461280&language=en_US&type=1
- JWT Bearer: https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_jwt_flow.htm&type=5
- Client Credentials: https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_client_credentials_flow.htm&type=5
- Token Exchange handler: https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/token-exchange-handler.html
- External Client App OAuth settings for PKCE and secrets: https://help.salesforce.com/s/articleView?id=xcloud.configure_external_client_app_oauth_settings.htm&type=5
- OAuth controls on new apps: https://help.salesforce.com/s/articleView?id=release-notes.rn_security_oauth_controls_new_apps.htm&release=262&type=5
- Connected App creation restricted: https://help.salesforce.com/s/articleView?id=xcloud.connected_app_manage_oauth.htm&language=en_US&type=5
