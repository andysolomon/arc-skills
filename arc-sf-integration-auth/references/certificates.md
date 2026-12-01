# Certificates and mutual TLS

Read this when a leg signs a JWT, Salesforce acts as SAML identity provider, or policy asks both sides to prove identity at the TLS layer. Lifetimes and sizes are in [limits.md](limits.md).

## Which certificate, where

| Use | Private key lives | Certificate goes | Type |
|---|---|---|---|
| Inbound JWT Bearer | Client's secret store | Uploaded to the External Client App | Self-signed is fine; the app trusts this exact certificate. Keypair generation and flow testing: `arc-sf-jwt-bearer`. Size limit: `jwt-bearer-certificate-size-max`. |
| Outbound JWT, JWT Bearer, or Client Credentials with JWT Assertion | Salesforce (Certificate and Key Management) | Given to the remote IdP | Self-signed or CA-signed, as the remote side requires. |
| Salesforce as SAML identity provider | Salesforce | Metadata given to each service provider | Self-signed is common; CA-signed if the SP requires it. |
| **Outbound mutual TLS** (Salesforce proves itself to the remote server) | Salesforce | Client certificate on the Named Credential | CA-signed with the Client Authentication extended key usage for production; self-signed only for internal or test networks. |
| **Inbound mutual TLS** (the client proves itself to Salesforce) | Client | Uploaded as a Mutual Authentication Certificate | CA-signed by a public CA with Client Authentication EKU; private PKI isn't accepted. |

## Inbound mutual TLS steps to record

1. Salesforce Support turns on the Mutual Authentication Certificate option (it's hidden until then).
2. Upload the client's CA-signed certificate.
3. Give the integration's API-only user the "Enforce SSL/TLS Mutual Authentication" permission through a permission set.
4. The client connects to the My Domain host on the mutual-TLS port (`inbound-mtls-port`) and presents its certificate with the full chain. A user with the permission who presents no certificate is refused.

Mutual TLS adds transport identity; the OAuth flow from [inbound-oauth.md](inbound-oauth.md) still runs on top.

## Expiry and rotation

Salesforce-generated self-signed certificates expire after a fixed lifetime set by key size (`salesforce-self-signed-cert-lifetime-2048`, `salesforce-self-signed-cert-lifetime-4096`); key size can't be changed after saving. A CA-signed certificate's lifetime is set by the CA. For every certificate, the decision record names an owner and a rotation step: create the replacement, update every reference (app, Named Credential, SSO setting), then delete the old one.

## Sources

- Certificates in Salesforce: https://help.salesforce.com/s/articleView?id=xcloud.security_keys_policy_and_rotation.htm&type=5
- Self-signed certificates: https://help.salesforce.com/s/articleView?id=xcloud.security_keys_creating.htm&type=5
- Mutual authentication for API login: https://help.salesforce.com/s/articleView?id=xcloud.security_keys_uploading_mutual_auth_cert.htm&type=5
- Configure the API client for mutual authentication: https://help.salesforce.com/s/articleView?id=xcloud.security_keys_uploading_mutual_auth_cert_api.htm&type=5
- Named Credential client certificate: https://help.salesforce.com/s/articleView?id=xcloud.nc_create_edit_named_credential.htm&type=5
- JWT Bearer certificate rules: https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_jwt_flow.htm&type=5
