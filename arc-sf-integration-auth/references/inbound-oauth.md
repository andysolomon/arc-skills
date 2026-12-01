# Inbound: OAuth flow and app

Read this for every leg where a system, app, device or person's client calls Salesforce APIs. Dates and numbers live in [limits.md](limits.md).

## Flow by client

Pick the first row that matches. All token and authorize requests go to the org's My Domain.

| Client | Flow | What the client holds | Notes |
|---|---|---|---|
| Web app on a server, acting for a signed-in person | **Web Server + PKCE** | client secret (kept on the server) + PKCE verifier | Returns a refresh token if the `refresh_token` scope is granted. |
| Mobile, desktop or single-page app acting for a person (cannot keep a secret) | **Web Server + PKCE, no secret** | PKCE verifier only | Untick "Require secret for Web Server flow" for this app. Mobile SDK does this. Never user-agent. |
| Server or scheduled job, no person, one fixed identity, secret storage available | **Client Credentials** | client ID + secret | Needs a run-as user on the app; every call acts as that user. My Domain host only. No refresh token. |
| Server or job, no person, prefers a private key over a shared secret, or must act as different named users | **JWT Bearer** | private key; the app holds the certificate | Signed JWT with `iss` = client ID, `sub` = username, `aud` as the JWT Bearer doc lists it (check current docs before using a My Domain value); RS256; no secret. Needs prior approval (admin pre-authorizes users through a permission set). No refresh token; mint a new JWT. CI for the sf CLI uses this. |
| Device or CLI with no usable browser | **Device** | client ID | Only through a local External Client App with a localhost callback (for example `http://localhost:1717/OauthRedirect`); Connected Apps and packaged apps are refused. |
| Microservices that already hold tokens from a central external identity provider | **Token Exchange** | the external token | An Apex class extending `Auth.Oauth2TokenExchangeHandler` validates the token and maps it to a Salesforce user. |
| App already holding a SAML assertion from a prior SSO | **SAML Bearer Assertion** | the assertion | App's certificate validates it. |
| Branded customer or partner login inside an off-platform app (Experience Cloud) | **Authorization Code and Credentials** (headless identity) | client ID; login form posts credentials | Headless login, registration and passwordless; see [sso.md](sso.md). |

### Never for new work

| Flow | Status | Use instead |
|---|---|---|
| Username-password | Blocked by default in orgs created since Summer '23; retired for Connected Apps (see `oauth-username-password-retirement`); External Client Apps don't offer it. | Client Credentials or JWT Bearer for machines; Web Server + PKCE for people. |
| User-agent, hybrid user-agent | Blocked in orgs created in Winter '27 or later; retired everywhere (see `oauth-user-agent-retirement`). Exposes the token to the browser. | Web Server (or hybrid web server) + PKCE. |

When an existing integration uses one of these, put the migration in the decision record as its own leg.

### Client Credentials or JWT Bearer?

Both are server-to-server with no person. Choose **Client Credentials** when one fixed integration identity is enough and the team can store a secret. Choose **JWT Bearer** when policy prefers asymmetric keys (nothing shared is sent over the wire), when one client must act as more than one Salesforce user, or when the tooling expects it (the sf CLI in CI). Either way the identity is a dedicated integration user; hardening that user belongs to `arc-sf-integration-security`.

## App type

| Situation | App |
|---|---|
| New inbound integration used in this org | **External Client App**, distribution state Local |
| Same app must install in other orgs | External Client App, Packaged, shipped in a second-generation managed package |
| An existing Connected App works and isn't being replaced | Keep it; note that new Connected Apps can't be created without a Support request (restricted since Spring '26 in the UI and Metadata API; package installs excepted) |
| Device flow | Local External Client App only (see table above) |

New apps of either kind are created with PKCE required for code flows and refresh-token rotation with an idle expiry (`refresh-token-idle-ttl-new-apps`). A client that reuses a rotated refresh token gets `invalid_grant` and must store the new token on every refresh.

## Policies this skill decides

| Policy | Decide |
|---|---|
| Flows enabled | Only the flow chosen above; one app per integration. |
| Scopes | The fewest that work: `api` for REST/SOAP data, `refresh_token` only when a person-facing flow needs offline access, `openid` for OIDC sign-in, others only by name. |
| Permitted users | "Admin approved users are pre-authorized", granted through a permission set, for JWT Bearer and any integration; self-authorize only for person-facing apps open to all users. |
| Run-as user | Client Credentials: the dedicated integration user. |
| Refresh token policy | Person-facing apps: rotate, expire when unused. Machine flows have no refresh token. |

IP relaxation, session timeout, high-assurance session and the integration user's licence and permissions go to `arc-sf-integration-security`.

## Sources

- OAuth flows overview: https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_flows.htm&type=5
- Block authorization flows: https://help.salesforce.com/s/articleView?id=sf.remoteaccess_disable_username_password_flow.htm&type=5
- User-agent retirement: https://help.salesforce.com/s/articleView?id=release-notes.rn_security_oauth_useragent.htm&release=264&type=5
- Username-password retirement: https://help.salesforce.com/s/articleView?id=005461279&language=en_US
- Device flow restriction: https://help.salesforce.com/s/articleView?id=005461280&language=en_US&type=1
- JWT Bearer: https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_jwt_flow.htm&type=5
- Client Credentials: https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_client_credentials_flow.htm&type=5
- Token Exchange handler: https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/token-exchange-handler.html
- External Client App OAuth settings (PKCE, secrets): https://help.salesforce.com/s/articleView?id=xcloud.configure_external_client_app_oauth_settings.htm&type=5
- OAuth controls on new apps: https://help.salesforce.com/s/articleView?id=release-notes.rn_security_oauth_controls_new_apps.htm&release=262&type=5
- Connected App creation restricted: https://www.salesforce.com/blog/spring-26-release-architect-highlights/
