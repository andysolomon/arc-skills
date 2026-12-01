# Limits

Read this at step 8. Every number in the decision record comes from this table by `id`. Write a number that isn't here as "check current docs". The arc-sf skills share ids, so a shared id has the same value in every skill. Recheck a row whose `checked` date is more than one release old.

| id | limit | value | source | checked |
|---|---|---|---|---|
| inbound-mtls-port | Port clients use for inbound mutual TLS on the My Domain host | 8443 | https://help.salesforce.com/s/articleView?id=xcloud.security_keys_uploading_mutual_auth_cert_api.htm&type=5 | 2026-12-01 |
| event-retention-hours | How long high-volume platform event and change event messages stay on the event bus for replay | 72 hours | https://developer.salesforce.com/docs/platform/pub-sub-api/guide/event-message-durability.html | 2026-12-01 |
| tls-minimum-version | Lowest TLS version Salesforce accepts on Hyperforce. TLS 1.0 and 1.1 are disabled. | TLS 1.2 | https://help.salesforce.com/s/articleView?id=000795010&language=en_US&type=1 | 2026-12-01 |
| tls-13-outbound-callouts | TLS 1.3 for outbound HTTPS callouts, used when the endpoint offers it. Callouts that need TLS 1.2 keep working. | supported from Winter '25 | https://help.salesforce.com/s/articleView?id=release-notes.rn_security_other_tls1_3.htm&language=en_US&release=252&type=5 | 2026-12-01 |
| data-classification-upload-rows | Rows in one Data Classification Upload CSV. Each row needs the object, the field, and the sensitivity level. | 10,000 | https://help.salesforce.com/s/articleView?id=sf.data_classification_set_up.htm&language=en_US | 2026-12-01 |
| data-classification-download-size | Data Classification Download file. It lists only fields with a sensitivity level, up to 2,000 per level. | 5 MB | https://help.salesforce.com/s/articleView?id=sf.data_classification_set_up.htm&language=en_US | 2026-12-01 |
| platform-event-permission-revoke-delay | Time after a user loses Create on a platform event until publishing stops | 10 minutes or less | https://developer.salesforce.com/docs/platform/pub-sub-api/guide/considerations.html | 2026-12-01 |
| cdc-permission-change-pubsub | Time until a permission change reaches an existing Pub/Sub API change event subscription. CometD subscribers see it only after a restart. | 10 minutes | https://developer.salesforce.com/docs/platform/pub-sub-api/guide/considerations.html | 2026-12-01 |
| private-connect-ready-wait | Wait after an outbound Private Connect connection reaches Ready before the first callout | up to 5 minutes | https://help.salesforce.com/apex/HTViewHelpDoc?id=sf.private_connect_outbound_aws.htm&language=en_us | 2026-12-01 |
| private-connect-hourly-data | Data each Private Connect direction may carry per org per hour with the base licence. Outbound traffic stops at the cap until the next hour. Add-on licences raise it to 56.48 GB. | 225 MB | https://help.salesforce.com/apex/HTViewHelpDoc?id=sf.private_connect_considerations.htm&language=en_US | 2026-12-01 |
| login-ip-ranges-ipv4-max | Most IPv4 addresses the login IP ranges on one profile may cover, enforced from Winter '26. Private 10.0.0.0/8 addresses in their own range don't count. | 16,777,216 | https://help.salesforce.com/s/articleView?id=sf.users_profiles_epui_login_ip_ranges.htm&language=en_US&type=5 | 2026-12-01 |
