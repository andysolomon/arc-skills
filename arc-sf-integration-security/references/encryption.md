# Encryption at rest and integration tools

Read this at step 7 when the org has Shield Platform Encryption, or when a moving field is Restricted, Mission Critical, HIPAA, or PCI. Retention numbers are in [limits.md](limits.md).

## How Shield Platform Encryption meets an integration

Shield Platform Encryption encrypts field values at rest in Salesforce. A user or integration user with read access to the field gets the plaintext value through the UI, the APIs, Apex, and Flow. The protection in transit is TLS, and the protection against over-reading is field-level security. So an integration that reads an encrypted field needs two controls: least-privilege field access from [integration-user.md](integration-user.md), and a transport from [component-security.md](component-security.md).

Shield Platform Encryption is a paid add-on. `platform-encryption-configure` decides the key model, such as Salesforce-managed tenant secrets, customer-supplied keys, or Cache-Only Keys. It also decides deterministic or probabilistic encryption per field. Classic encryption, the encrypted custom text field, is a different feature.

## Tool compatibility

| Tool | Carries encrypted data | Action |
|---|---|---|
| REST, SOAP, GraphQL, and Bulk API 2.0 | Yes. Reads return plaintext to a user with field access. | Grant field access only for the fields the flow needs |
| Apex callouts, Apex REST and SOAP services, Flow, and outbound messages | Yes. They send the value they read. | Same as above. Confirm the remote store is protected to the same level. |
| Change Data Capture | Yes. Field values reach subscribers in plaintext, filtered by field-level security. | Turn on event bus encryption. Without it, change events sit in clear text on the event bus for `event-retention-hours`. |
| Platform events | Yes, through event bus encryption. Platform event fields themselves can't be selected for field encryption. | Turn on event bus encryption |
| Salesforce Connect external objects, through OData, cross-org, or a custom Apex adapter | No. External object fields can't be encrypted, and encrypted fields can't be used in external lookup relationships. | Keep the data in the remote system under its own encryption, or replicate it into a Salesforce object and encrypt it there |
| PushTopic and generic streaming | Not for new work | Use Change Data Capture or platform events through Pub/Sub API |
| Any other Salesforce app | Check the list of apps that don't support Shield Platform Encryption | Name the app in the open questions until it is confirmed |

## Event bus encryption

1. Create a tenant secret of type **Event Bus** on the Key Management page, or upload your own key. The encryption setting appears only after that secret exists.
2. Turn on **Encrypt Change Data Capture Events and Platform Events** in the Encryption Policy section of the Encryption Settings page. One setting covers both kinds of event.
3. Salesforce then encrypts the whole payload before storage and decrypts it on delivery. Once the setting is on, it encrypts the fields of every tracked object, not only the encrypted fields.

Key rotation doesn't re-encrypt stored events. Salesforce decrypts them with the archived key. If you destroy a key, stored events encrypted with it can't be decrypted or delivered. Record that consequence before anyone destroys a key during the retention window.

## Sources

- Shield Platform Encryption considerations: https://help.salesforce.com/s/articleView?id=xcloud.security_pe_considerations_general.htm&language=en_US&type=5
- Apps that don't support Shield Platform Encryption: https://help.salesforce.com/s/articleView?id=security_pe_considerations_apps.htm&language=en_US&type=5
- Encrypt event bus data: https://help.salesforce.com/s/articleView?id=security_pe_eventbus_enable.htm&language=en_US&type=5
- Change events for encrypted data: https://developer.salesforce.com/docs/platform/change-data-capture/guide/cdc-security-shield-encryption.html
- Capturing changes and encrypting the payload: https://developer.salesforce.com/docs/platform/change-data-capture/guide/cdc-security-shield-process.html
- Platform event encryption: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-encryption.html
