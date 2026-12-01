# Single sign-on and user login

Read this when a person signs in once across Salesforce and other systems, signs in with a social account, has their password checked elsewhere, or logs in through a branded page outside Salesforce.

## Mechanism by need

| Need | Mechanism | Salesforce is |
|---|---|---|
| Employees sign in to Salesforce with the corporate identity provider, such as Okta or Entra ID | SAML 2.0 SSO setting, or an OpenID Connect Auth. Provider if the identity provider prefers OpenID Connect | Service provider |
| A third-party app trusts Salesforce logins | External Client App with SAML, configured only through Metadata API with distribution state Local. For OpenID Connect, an External Client App with OAuth and the `openid` scope. | Identity provider |
| Customers sign in with Google, Apple, Facebook, or a similar social account | Auth. Provider for social sign-on, with a registration handler | Relying party |
| Passwords must stay in an on-premises directory, and no identity provider that supports SSO exists | Delegated authentication. Salesforce sends the username and password to the customer's SOAP web service, which answers yes or no. The "Is Single Sign-On Enabled" permission turns delegated authentication on per user. | Caller of the customer's service |
| Customers or partners log in through a branded page inside an off-platform web or mobile app | Headless identity on an Experience Cloud site, through the Authorization Code and Credentials flow, headless registration, and passwordless login | Identity provider, without its login UI |

When an identity provider exists, prefer SAML or OpenID Connect over delegated authentication. Delegated authentication sends the password to Salesforce on every login. It also gives no single sign-on across other apps.

## SAML decisions to record

| Decision | Options |
|---|---|
| Who starts the login | **SP-initiated.** The user goes to the service provider and is redirected to the identity provider. When Salesforce is service provider, the user starts at the My Domain login page and clicks the identity provider button. **IdP-initiated.** The user starts at the identity provider, which posts an assertion to the service provider with no SAML request. |
| How the user is matched | The assertion subject is the Federation ID or the Salesforce username. Federation ID is recommended because it stays stable when usernames change. |
| First-login provisioning | Standard just-in-time provisioning creates or updates the user from assertion attributes. Custom just-in-time provisioning uses an Apex class that implements `Auth.SamlJitHandler`. Auth. Providers use an Apex `Auth.RegistrationHandler`. |
| Certificates | The identity provider signs assertions. When Salesforce is identity provider, pick its signing certificate. See [certificates.md](certificates.md). |

## OpenID Connect sign-in

OpenID Connect is the identity layer on OAuth 2.0. The app runs the Web Server flow with PKCE and the `openid` scope, and receives an ID token. Use the flow table in [inbound-oauth.md](inbound-oauth.md) for the OAuth part.

`arc-sf-integration-security` owns MFA for SSO users, login policies, and session settings. The MFA decision covers whether the identity provider or Salesforce runs MFA.

## Sources

- Single sign-on: https://help.salesforce.com/s/articleView?id=xcloud.sso_about.htm&type=5
- Salesforce as identity provider: https://help.salesforce.com/s/articleView?id=xcloud.sso_sfdc_idp_parent.htm&type=5
- SAML service provider as an External Client App: https://help.salesforce.com/s/articleView?id=xcloud.meta_external_client_app_saml.htm&type=5
- Delegated authentication: https://help.salesforce.com/s/articleView?id=xcloud.sso_delauthentication.htm&type=5
- Headless identity, code and credentials flow: https://developer.salesforce.com/docs/platform/headless-identity-impl-guide/guide/headless-identity-enable-auth-code-creds-flow.html
