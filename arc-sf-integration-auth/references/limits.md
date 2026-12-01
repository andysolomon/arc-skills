# Limits and dates

Every number or date in the decision record comes from this table. The arc-sf skills share ids. Reuse an id when the same limit appears in another skill. Recheck a row whose `checked` date is more than one release old.

| id | limit | value | source | checked |
|---|---|---|---|---|
| jwt-bearer-certificate-size-max | Largest certificate the app accepts for JWT Bearer. Use DER if the certificate is larger. | 4 KB | https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_jwt_flow.htm&type=5 | 2026-12-01 |
| refresh-token-idle-ttl-new-apps | Idle lifetime of an unused refresh token on newly created apps. Each use resets the lifetime. | 30 days | https://help.salesforce.com/s/articleView?id=release-notes.rn_security_oauth_controls_new_apps.htm&release=262&type=5 | 2026-12-01 |
| oauth-new-app-controls-enforced | PKCE, refresh-token rotation, and idle TTL enforced on new External Client Apps and Connected Apps. PKCE on by default for all new apps. | from July 2026; PKCE auto-enabled from August 2026 | https://help.salesforce.com/s/articleView?id=release-notes.rn_security_oauth_controls_new_apps.htm&release=262&type=5 | 2026-12-01 |
| connected-app-creation-restricted | New Connected App creation off by default in the UI and Metadata API. Package installs are excepted, and Support can turn creation back on. | Spring '26 onward | https://www.salesforce.com/blog/spring-26-release-architect-highlights/ | 2026-12-01 |
| oauth-username-password-blocked-new-orgs | Username-password flow blocked by default | orgs created in Summer '23 or later | https://help.salesforce.com/s/articleView?id=release-notes.rn_security_username-password_flow_blocked_by_default.htm&release=244&type=5 | 2026-12-01 |
| oauth-username-password-retirement | Username-password flow no longer supported for Connected Apps, with no opt-out | 2027-02-20 | https://help.salesforce.com/s/articleView?id=005461279&language=en_US | 2026-12-01 |
| oauth-user-agent-blocked-new-orgs | User-agent and hybrid user-agent flows blocked | orgs created in Winter '27 or later | https://help.salesforce.com/s/articleView?id=release-notes.rn_security_oauth_useragent.htm&release=264&type=5 | 2026-12-01 |
| oauth-user-agent-retirement | User-agent and hybrid user-agent flows retirement enforced | 2027-02-20 | https://help.salesforce.com/s/articleView?id=release-notes.rn_security_oauth_useragent.htm&release=264&type=5 | 2026-12-01 |
| oauth-device-flow-restriction-enforced | Device flow allowed only for local External Client Apps with a localhost callback, such as `http://localhost:1717/OauthRedirect`. Connected Apps and packaged apps lose the flow. | enforced 2026-11-30 | https://help.salesforce.com/s/articleView?id=005461280&language=en_US&type=1 | 2026-12-01 |
| inbound-mtls-port | Port clients use for inbound mutual TLS on the My Domain host | 8443 | https://help.salesforce.com/s/articleView?id=xcloud.security_keys_uploading_mutual_auth_cert_api.htm&type=5 | 2026-12-01 |
| salesforce-self-signed-cert-lifetime-2048 | Lifetime of a Salesforce self-signed certificate with a 2048-bit key | 1 year | https://help.salesforce.com/s/articleView?id=xcloud.security_keys_creating.htm&type=5 | 2026-12-01 |
| salesforce-self-signed-cert-lifetime-4096 | Lifetime of a Salesforce self-signed certificate with a 4096-bit key | 2 years | https://help.salesforce.com/s/articleView?id=xcloud.security_keys_creating.htm&type=5 | 2026-12-01 |
