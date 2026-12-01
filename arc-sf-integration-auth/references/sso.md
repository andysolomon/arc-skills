# Single sign-on and user login

Read this when a person signs in once across Salesforce and other systems, signs in with a social account, has their password checked elsewhere, or logs in through a branded page outside Salesforce.

## Mechanism by need

| Need | Mechanism | Salesforce is |
|---|---|---|
| Employees sign in to Salesforce with the corporate identity provider (Okta, Entra ID, and so on) | **SAML 2.0 SSO** setting, or an **OpenID Connect Auth. Provider** if the IdP prefers OIDC | Service provider |
| A third-party app trusts Salesforce logins | **External Client App** with SAML (configured through Metadata API only, distribution Local) or with OAuth + `openid` scope for OIDC | Identity provider |
| Customers sign in with Google, Apple, Facebook and similar | **Auth. Provider** (social sign-on) with a registration handler | Relying party |
| Passwords must stay in an on-premises directory with no SSO-capable IdP | **Delegated authentication**: Salesforce sends the username and password to the customer's SOAP web service, which answers yes or no; switched on per user by the "Is Single Sign-On Enabled" permission | Caller of the customer's service |
| Customers or partners log in through a branded page inside an off-platform web or mobile app | **Headless identity** (Authorization Code and Credentials flow, headless registration, passwordless) on an Experience Cloud site | Identity provider, without its login UI |

Prefer SAML or OIDC over delegated authentication whenever an IdP exists: delegated authentication sends the password to Salesforce on every login and gives no single sign-on across other apps.

## SAML decisions to record

| Decision | Options |
|---|---|
| Who starts the login | **SP-initiated**: the user goes to the service provider (for Salesforce, the My Domain login page with an IdP button) and is redirected to the IdP. **IdP-initiated**: the user starts at the IdP, which posts an assertion straight to the service provider with no SAML request. |
| How the user is matched | Assertion subject is the **Federation ID** (recommended: stable when usernames change) or the Salesforce username. |
| First-login provisioning | **Just-in-time provisioning** creates or updates the user from assertion attributes (standard), or from an Apex class implementing `Auth.SamlJitHandler` (custom). Auth. Providers use an Apex `Auth.RegistrationHandler`. |
| Certificates | The IdP signs assertions; when Salesforce is IdP, pick its signing certificate (see [certificates.md](certificates.md)). |

## OIDC and OAuth for sign-in

OpenID Connect is the identity layer on OAuth 2.0: the app runs Web Server + PKCE with the `openid` scope and gets an ID token. Use the flow table in [inbound-oauth.md](inbound-oauth.md) for the OAuth part.

MFA for SSO users (IdP MFA versus Salesforce MFA), login policies and session settings go to `arc-sf-integration-security`.

## Sources

- Single sign-on: https://help.salesforce.com/s/articleView?id=xcloud.sso_about.htm&type=5
- Salesforce as identity provider: https://help.salesforce.com/s/articleView?id=xcloud.sso_sfdc_idp_parent.htm&type=5
- SAML service provider as an External Client App: https://help.salesforce.com/s/articleView?id=xcloud.meta_external_client_app_saml.htm&type=5
- Delegated authentication: https://help.salesforce.com/s/articleView?id=xcloud.sso_delauthentication.htm&type=5
- Headless identity (code and credentials flow): https://developer.salesforce.com/docs/platform/headless-identity-impl-guide/guide/headless-identity-enable-auth-code-creds-flow.html
