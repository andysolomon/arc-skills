# Outbound: Named Credential and External Credential

Read this for every leg where Salesforce calls a remote system (Apex callout, External Services, Flow HTTP callout, Salesforce Connect).

## The shape

- A **Named Credential** holds the endpoint URL (and optional client certificate and custom headers). Code calls `callout:<NamedCredential>/path`; no Remote Site Setting is needed for that URL.
- An **External Credential** holds how to authenticate: the protocol and one or more **principals**. Several Named Credentials can share one External Credential.
- Users get to a principal through **External Credential Principal Access** on a permission set. A callout by a user without that access fails.
- **Legacy Named Credentials** (URL and auth in one record) are deprecated and no longer enhanced. Don't create new ones; when one exists, add a migration row to the decision record.

## Principal type from the remote access model

| Remote system knows | Principal type | Notes |
|---|---|---|
| One shared account for the whole org (a service account, one API key) | **Named Principal** | An admin authenticates once; everyone with principal access uses it. |
| Each Salesforce user as themselves, with their own permissions there | **Per User Principal** | Each user authenticates once (their own user external credential); see "Permission Concepts for User External Credentials". |
| Nobody (public endpoint) | **Named Principal** with the No Authentication protocol | Still goes through a Named Credential so the URL is managed. |

## Protocol from what the remote side accepts

| Remote accepts | External Credential protocol | Principal types |
|---|---|---|
| OAuth 2.0 with a person consenting once in a browser | OAuth 2.0, **Browser Flow** (uses an Auth. Provider for the remote IdP) | Named or Per User |
| OAuth 2.0 machine-to-machine with client ID + secret | OAuth 2.0, **Client Credentials with Client Secret** | Named |
| OAuth 2.0 machine-to-machine with a signed JWT client assertion | OAuth 2.0, **Client Credentials with JWT Assertion** (Salesforce certificate signs) | Named (set automatically) |
| OAuth 2.0 JWT bearer grant | OAuth 2.0, **JWT Bearer Flow** | Named or Per User |
| A signed JWT sent directly as the bearer token | **JWT** | Named or Per User |
| Username and password | **Basic** | Named or Per User |
| AWS services | **AWS Signature Version 4** (IAM User, STS, or Roles Anywhere with a certificate) | Named only |
| An API key or token in a header or query, or anything else | **Custom** (secret parameters referenced in custom headers by formula) | Named only; status always shows Unknown |
| Nothing | **No Authentication** | Named only |

If the remote side needs mutual TLS on top, add a client certificate to the Named Credential (see [certificates.md](certificates.md)).

## Decide and record

For each outbound leg: Named Credential name and URL; External Credential name; protocol; principal name and type; the permission set that grants principal access; and, for Per User, how users are told to authenticate. Where the secret value itself is kept and rotated is the security skill's call.

## Optional infrastructure as code

The `alchemy-salesforce` provider can manage these as code instead of metadata deploys: `Salesforce.NamedCredential`, `Salesforce.ExternalCredential`, `Salesforce.ExternalCredentialPrincipalAccess`, `Salesforce.ExternalCredentialSecret`, `Salesforce.ExternalClientApp`, `Salesforce.RemoteSiteSetting`, `Salesforce.CspTrustedSite`, `Salesforce.PermissionSetAssignment`. Offer it when the team already deploys with Alchemy; it doesn't cover anything else on the build list.

## Sources

- Authentication protocols for Named Credentials: https://help.salesforce.com/s/articleView?id=sf.nc_auth_protocols.htm&type=5
- Named Credentials and External Credentials: https://help.salesforce.com/s/articleView?id=xcloud.nc_named_creds_and_ext_creds.htm&type=5
- Permission concepts for user external credentials: https://help.salesforce.com/s/articleView?id=xcloud.nc_user_external_credentials_permissions.htm&type=5
- Client Credentials with JWT Assertion: https://help.salesforce.com/s/articleView?id=xcloud.nc_create_edit_oath_jwt_assertion_ext_cred.htm&type=5
- Legacy Named Credentials: https://help.salesforce.com/s/articleView?id=sf.named_credentials_legacy_about.htm&type=5
- ExternalCredential metadata: https://developer.salesforce.com/docs/platform/api-metadata/references/meta-types/metadata-externalcredential.html
- Named Credentials developer guide: https://developer.salesforce.com/docs/platform/named-credentials/guide/get-started.html
