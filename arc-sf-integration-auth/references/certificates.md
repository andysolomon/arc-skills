# Certificates and mutual TLS

Read this when a leg signs a JWT, Salesforce acts as SAML identity provider, or policy asks both sides to prove identity at the TLS layer. Lifetimes and sizes are in [limits.md](limits.md).

## Which certificate, where

| Use | Private key lives | Certificate goes | Type |
|---|---|---|---|
| Inbound JWT Bearer | Client's secret store | Uploaded to the External Client App | Self-signed works, because the app trusts this exact certificate. `arc-sf-jwt-bearer` generates the keypair and tests the flow. The size limit is `jwt-bearer-certificate-size-max`. |
| Outbound JWT, JWT Bearer, or Client Credentials with JWT Assertion | Salesforce, in Certificate and Key Management | Given to the remote identity provider | Self-signed or CA-signed, as the remote side requires. |
| Salesforce as SAML identity provider | Salesforce | Metadata given to each service provider | Self-signed is common. Use CA-signed when the service provider requires it. |
| Outbound mutual TLS, where Salesforce proves itself to the remote server | Salesforce | Client certificate on the Named Credential | Production uses CA-signed with the Client Authentication extended key usage. Self-signed is for internal or test networks only. |
| Inbound mutual TLS, where the client proves itself to Salesforce | Client | Uploaded as a Mutual Authentication Certificate | CA-signed with the Client Authentication extended key usage. A public CA certificate must chain to a root listed at `/cacerts.jsp` on the instance. Check current docs before using a private CA. |

## Inbound mutual TLS steps to record

1. If Certificate and Key Management shows no Upload Mutual Authentication Certificate option, ask Salesforce to turn it on.
2. Upload the client's CA-signed certificate. Since `mtls-client-cert-separate-hierarchy`, a public CA client certificate can't also carry the server authentication EKU.
3. Give the integration's API-only user the "Enforce SSL/TLS Mutual Authentication" permission through a permission set.
4. The client connects to the My Domain host on the mutual TLS port, `inbound-mtls-port`, and presents its certificate with the full chain. Salesforce refuses a user who has the permission and presents no certificate.

Mutual TLS adds transport identity. The OAuth flow from [inbound-oauth.md](inbound-oauth.md) still runs on top of it.

## Expiry and rotation

A self-signed certificate that Salesforce generates expires after a fixed lifetime set by its key size. The lifetimes are `salesforce-self-signed-cert-lifetime-2048` and `salesforce-self-signed-cert-lifetime-4096`. The key size can't change after you save the certificate. The CA sets the lifetime of a CA-signed certificate. For public CAs, the cap is `public-ca-cert-max-lifespan`, so plan rotation more often.

For every certificate, the decision record names an owner and a rotation step. Rotation creates the replacement, updates every app, Named Credential, and SSO setting that refers to the old certificate, and then deletes the old certificate.

## Sources

- Certificates in Salesforce: https://help.salesforce.com/s/articleView?id=xcloud.security_keys_policy_and_rotation.htm&type=5
- Self-signed certificates: https://help.salesforce.com/s/articleView?id=xcloud.security_keys_creating.htm&type=5
- Mutual authentication for API login: https://help.salesforce.com/s/articleView?id=xcloud.security_keys_uploading_mutual_auth_cert.htm&type=5
- Configure the API client for mutual authentication: https://help.salesforce.com/s/articleView?id=xcloud.security_keys_uploading_mutual_auth_cert_api.htm&type=5
- Named Credential client certificate: https://help.salesforce.com/s/articleView?id=xcloud.nc_create_edit_named_credential.htm&type=5
- JWT Bearer certificate rules: https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_jwt_flow.htm&type=5
