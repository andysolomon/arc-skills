# Outbound: Named Credential and External Credential

Read this for every leg where Salesforce calls a remote system through an Apex callout, External Services, a Flow HTTP callout, or Salesforce Connect.

## How the records fit together

- A **Named Credential** holds the endpoint URL, plus an optional client certificate and custom headers. Code calls `callout:<NamedCredential>/path`. That URL needs no Remote Site Setting.
- An **External Credential** holds the authentication: the protocol and one or more **principals**. Several Named Credentials can share one External Credential.
- Users reach a principal through **External Credential Principal Access** on a permission set. A callout by a user without that access fails.
- A **legacy Named Credential** keeps the URL and the authentication in one record. Legacy Named Credentials are deprecated and get no new features. Don't create new ones. When one exists, add a migration row to the decision record.

## Principal type from the remote access model

| Remote system knows | Principal type | Notes |
|---|---|---|
| One shared account for the whole org, such as a service account or one API key | Named Principal | An admin authenticates once. Everyone with principal access uses that same credential. |
| Each Salesforce user as themselves, with their own permissions there | Per User Principal | Each user authenticates once and gets their own user external credential. See "Permission Concepts for User External Credentials". |
| Nobody, because the endpoint is public | Named Principal with the No Authentication protocol | The callout still goes through a Named Credential, so the URL stays managed in one record. |

## Protocol from what the remote side accepts

| Remote accepts | External Credential protocol | Principal types |
|---|---|---|
| OAuth 2.0 with a person who consents once in a browser | OAuth 2.0, Browser Flow, with an External Auth Identity Provider or Auth. Provider for the remote identity provider | Named or Per User |
| OAuth 2.0 machine-to-machine with a client ID and secret | OAuth 2.0, Client Credentials with Client Secret | Named |
| OAuth 2.0 machine-to-machine with a signed JWT client assertion | OAuth 2.0, Client Credentials with JWT Assertion, signed by a Salesforce certificate | Named, set automatically |
| OAuth 2.0 JWT bearer grant | OAuth 2.0, JWT Bearer Flow | Named or Per User |
| A signed JWT sent directly as the bearer token | JWT | Named or Per User |
| Username and password | Basic | Named or Per User |
| AWS services | AWS Signature Version 4, through an IAM User, STS, or Roles Anywhere with a certificate | Named only |
| An API key or token in a header or query, or anything else | Custom, with secret parameters that custom headers reference by formula | Named only. Status always shows Unknown. |
| Nothing | No Authentication | Named only |

If the remote side also needs mutual TLS, add a client certificate to the Named Credential. See [certificates.md](certificates.md).

## Decide and record

Record these items for each outbound leg:

- Named Credential name and URL
- External Credential name
- Protocol
- Principal name and type
- Permission set that grants principal access
- For Per User, how users learn to authenticate

Storage and rotation of the secret value belong to `arc-sf-integration-security`.

## Optional infrastructure as code

The `alchemy-salesforce` provider can manage these resources as code instead of metadata deploys: `Salesforce.NamedCredential`, `Salesforce.ExternalCredential`, `Salesforce.ExternalCredentialPrincipalAccess`, `Salesforce.ExternalCredentialSecret`, `Salesforce.ExternalClientApp`, `Salesforce.RemoteSiteSetting`, `Salesforce.CspTrustedSite`, and `Salesforce.PermissionSetAssignment`. Offer the provider when the team already deploys with Alchemy. It covers nothing else on the build list.

## Sources

- Authentication protocols for Named Credentials: https://help.salesforce.com/s/articleView?id=sf.nc_auth_protocols.htm&type=5
- Named Credentials and External Credentials: https://help.salesforce.com/s/articleView?id=xcloud.nc_named_creds_and_ext_creds.htm&type=5
- Permission concepts for user external credentials: https://help.salesforce.com/s/articleView?id=xcloud.nc_user_external_credentials_permissions.htm&type=5
- Client Credentials with JWT Assertion: https://help.salesforce.com/s/articleView?id=xcloud.nc_create_edit_oath_jwt_assertion_ext_cred.htm&type=5
- Legacy Named Credentials: https://help.salesforce.com/s/articleView?id=sf.named_credentials_legacy_about.htm&type=5
- ExternalCredential metadata: https://developer.salesforce.com/docs/platform/api-metadata/references/meta-types/metadata-externalcredential.html
- Named Credentials developer guide: https://developer.salesforce.com/docs/platform/named-credentials/guide/get-started.html
- External Credential with an external auth identity provider: https://developer.salesforce.com/docs/platform/named-credentials/guide/nc-populate-external-credentials.html
