# Network and session limits

Read this at step 4 for every inbound leg, and for every person-facing app that `arc-sf-integration-auth` chose. Port numbers and delays are in [limits.md](limits.md).

## Where the integration may log in from

| Control | What it does | Decide |
|---|---|---|
| Login IP ranges on the profile | Salesforce denies a login from any address outside the ranges once the profile has one range. Deleting every range removes the restriction. | Set the client's egress ranges when the client calls from fixed addresses. The ranges apply to every user on the profile, so integrations from different networks need separate profiles. One profile's ranges can cover at most `login-ip-ranges-ipv4-max` IPv4 addresses. |
| **Enforce login IP ranges on every request** in Session Settings | Checks the login IP ranges on each request, including requests from client apps. Without it, Salesforce checks only at login, so a stolen token works from anywhere. | Turn it on when any integration profile has ranges. It is org-wide, so first confirm every profile's ranges cover its users. If the CRM Analytics Integration or Security User profile has ranges, add every Salesforce IP range and 10.0.0.0/8 to it. |
| Trusted IP ranges in Network Access | Lets users log in from these addresses without an identity challenge. It blocks nothing. | Never use it as an allowlist. |
| Login hours on the profile | Salesforce denies logins outside the hours. A person who is logged in when the hours end can view the current page but can't act. | Set them only when the integration runs in a fixed window. Check current docs for what happens to an API session already open when the hours end. |
| **Lock sessions to the IP address from which they originated** in Session Settings | Ties a session to its login address, which stops a hijacked session from working elsewhere. It is org-wide. | Leave it off when any client uses Pub/Sub API or Private Connect. Pub/Sub API calls fail with it on, and Private Connect doesn't support it. Otherwise turn it on when clients keep one egress address. A client behind rotating egress addresses breaks. |

When the client runs on a cloud platform without fixed egress addresses, it can't use login IP ranges. Use mutual TLS from `arc-sf-integration-auth`, or Private Connect, instead. An inbound Private Connect connection gets source IP addresses that don't change after provisioning, so they can become the login IP ranges.

## App policies handed over from auth

`arc-sf-integration-auth` picks the app and flow. This skill sets these policies on that External Client App or kept Connected App.

| Policy | Decide |
|---|---|
| IP Relaxation | Keep the default, **Enforce IP restrictions**, for every integration. Use **Enforce IP restrictions, but relax for refresh tokens** only for a person-facing mobile app. Never pick **Relax IP restrictions** for a machine client. The JWT Bearer and SAML bearer flows always enforce IP restrictions, whatever the policy says. |
| Session timeout | Access tokens last as long as the session timeout. JWT-based access tokens take their timeout from the app policies instead. Use the shortest timeout the client tolerates. A machine client mints a new token when the old one expires. |
| Permitted users | Already set by auth to admin pre-authorized. Confirm the permission set grants the app only to the integration user. |

## MFA

| Login | MFA position |
|---|---|
| Client Credentials or JWT Bearer | No UI login happens, so MFA doesn't apply. Login IP ranges and the API-only profile do the work. |
| Web Server flow or another flow with a UI login | The person logs in through the UI, so the org's MFA requirement applies. |
| SSO through a corporate identity provider | Record whether the identity provider runs MFA. Salesforce accepts the identity provider's MFA. Don't add a second prompt. |
| API logins that need a second factor anyway | Assign the **Multi-Factor Authentication for API Logins** permission. Most machine clients can't answer a prompt, so use it only for people with client tools such as Data Loader. |

The old **Waive Multi-Factor Authentication for Exempt Users** permission no longer exempts anyone once Salesforce enforces MFA in the org. Don't plan around it.

## Private Connect

Private Connect routes traffic between Salesforce and an AWS VPC over AWS PrivateLink instead of the public internet. It is a paid add-on and works with AWS only. Each provisioned connection needs its own licence. Check current docs for the regions and for Government Cloud.

| Direction | How it works | Record |
|---|---|---|
| Inbound, AWS to Salesforce | An interface endpoint in the VPC uses the service name from the Private Connect setup page. A Route 53 private hosted zone maps the org's My Domain to that endpoint. An admin creates the inbound connection in Setup from the endpoint ID. | VPC, region, endpoint ID, and the private hosted zone |
| Outbound, Salesforce to AWS | The AWS endpoint service allows the Salesforce IAM role. An admin creates the outbound connection in Setup from the endpoint service name. The Named Credential sets its outbound network connection, which makes it a private endpoint Named Credential. Apex, External Services, and Salesforce Connect callouts through it stay private. | Endpoint service name and the Named Credential that uses it |

A connection carries traffic only in Ready status. Wait `private-connect-ready-wait` after Ready before the first callout.

Record these limits for each leg:

- Inbound Private Connect accepts only the standard HTTPS port. It can't carry inbound mutual TLS on `inbound-mtls-port`, so a leg uses one or the other.
- Apex Continuation callouts and locked sessions don't work over Private Connect.
- Each direction may carry `private-connect-hourly-data` per hour on the base licence. Outbound traffic stops at the cap until the next hour. The inbound cap is contractual, so someone monitors it.

## Sources

- Restrict login IP addresses in profiles: https://help.salesforce.com/s/articleView?id=sf.users_profiles_epui_login_ip_ranges.htm&language=en_US&type=5
- Session security settings: https://help.salesforce.com/s/articleView?id=sf.admin_sessions.htm&language=en_US&type=5
- Trusted IP ranges: https://help.salesforce.com/s/articleView?id=xcloud.security_networkaccess.htm&type=5
- Login hours: https://help.salesforce.com/s/articleView?language=en_US&id=platform.login_hours.htm&type=5
- Integration users and CRM Analytics IP ranges: https://help.salesforce.com/s/articleView?id=000384569&language=en_US
- OAuth access policies and IP relaxation: https://help.salesforce.com/s/articleView?id=xcloud.connected_app_manage_oauth.htm&language=en_US&type=5
- MFA for API access: https://help.salesforce.com/s/articleView?language=en_US&id=xcloud.security_require_2fa_api.htm&type=5
- Private Connect inbound: https://help.salesforce.com/apex/HTViewHelpDoc?id=private_connect_inbound_aws.htm
- Private Connect outbound: https://help.salesforce.com/apex/HTViewHelpDoc?id=sf.private_connect_outbound_aws.htm&language=en_us
- Private Connect considerations: https://help.salesforce.com/apex/HTViewHelpDoc?id=sf.private_connect_considerations.htm&language=en_US
- Pub/Sub API and locked sessions: https://developer.salesforce.com/docs/platform/pub-sub-api/guide/considerations.html
