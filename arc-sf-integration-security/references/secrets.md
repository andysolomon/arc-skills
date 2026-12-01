# Secret storage

Read this at step 6 for every password, client secret, API key, private key, HMAC key, or token the integration uses. `arc-sf-integration-auth` picks the protocol. This file picks where the secret value lives and who rotates it.

## Store by situation

Pick the first row that matches.

| Secret | Store | Who can read it back |
|---|---|---|
| Any credential for a Salesforce callout | An External Credential principal behind a Named Credential. For an API key in a header, use the Custom protocol with an authentication parameter that a custom header references by formula. | Nobody. The runtime reads it for the callout. SOQL, Apex, and the APIs can't read the stored values. |
| A secret that a managed package needs at run time, that changes often, takes effect at once, or differs by profile or user | Protected custom setting in the managed package | Only Apex and formulas in the package's namespace. Subscriber admins can't read it. |
| A secret that a managed package ships the same to every org, moves between environments by deployment, and needs no post-install step | Protected custom metadata type in the managed package. Use package-protected in a second-generation package to hide it from other packages in the same namespace. | Only Apex in the package's namespace |
| A secret that org Apex must read and no callout uses, such as an HMAC key to verify inbound webhooks, outside any managed package | A field encrypted with Shield Platform Encryption or Classic encryption, on an object only the integration's permission set can read | Users with read access to the field and object |
| The client side of an inbound leg, such as the remote client's secret or private key | The remote system's secret manager or vault | The remote team |

## Never

| Place | Why |
|---|---|
| Apex code, Flow constants, or a static resource | Anyone who can read metadata reads the secret. Source control keeps it forever. |
| A public custom setting or public custom metadata type | Public visibility hides nothing. Admins, other packages, and API clients with access can read the value. |
| A protected custom setting or protected custom metadata type outside a managed package | Outside a managed package, protection doesn't apply, and the type behaves as public. |
| A remote site setting plus a secret in a custom setting | Replace it with a Named Credential and an External Credential |
| A new legacy Named Credential | Legacy Named Credentials are deprecated. Migrate existing ones through `arc-sf-integration-auth`. |

## Rotation

| Secret | Rotation step to record |
|---|---|
| External Credential principal value | Update the principal's parameter. Callouts pick up the new value with no deployment. |
| Protected custom setting value | The package's admin page or post-install code writes the new value. Callers read it on the next transaction. |
| Protected custom metadata record | Ship a new package version or deploy the record |
| Client secret of an External Client App | Issue a new secret on the app, update the client's vault, then retire the old secret. `integration-connectivity-connected-app-configure` does the app side. |
| Signing certificate | Follow the expiry and rotation step in the auth record |

Every secret in the decision record names a rotation owner and a trigger, such as a schedule, a staff change, or a suspected leak.

## Sources

- Named Credentials and External Credentials: https://help.salesforce.com/s/articleView?id=xcloud.nc_named_creds_and_ext_creds.htm&type=5
- User external credentials permissions: https://help.salesforce.com/s/articleView?id=xcloud.nc_user_external_credentials_permissions.htm&type=5
- Custom metadata protection: https://help.salesforce.com/s/articleView?language=en_US&id=platform.custommetadatatypes_protection.htm&type=5
- Custom settings protection: https://help.salesforce.com/s/articleView?language=en_US&id=sf.cs_schema_settings.htm&type=5
- Storing sensitive data, secure coding guide: https://developer.salesforce.com/docs/platform/secure-coding/guide/secure-coding-storing-sensitive-data.html
- Legacy Named Credentials: https://help.salesforce.com/s/articleView?id=xcloud.named_credentials_legacy_about.htm&type=5
