# Component security, transport, and message integrity

Read this at step 5. Find each component from the pattern record in the first table. Then pick transport options and integrity controls from the sections below. TLS versions are in [limits.md](limits.md).

## Security by component

| Component | Transport | Access control | Integrity and other controls |
|---|---|---|---|
| Apex HTTP callout, Flow HTTP callout, External Services | TLS, at least `tls-minimum-version`. The remote firewall allows Salesforce's IP ranges, or Private Connect carries the call. | Named Credential with External Credential principal access through a permission set | Sign or hash the body with the Apex `Crypto` class when the remote side must detect tampering |
| Apex SOAP callout from WSDL2Apex | As the HTTP callout | As the HTTP callout | WSDL2Apex stubs add no WS-Security headers. See the WS-Security section. |
| Outbound message | TLS. The listener can require the Salesforce API client certificate, downloaded from Setup on the API page. The listener allows Salesforce's IP ranges. | **User to send as** is the integration user. Session ID off unless needed. | The listener checks the organization ID in each message, because an IP allowlist can't tell one Salesforce org from another. |
| Platform event that Salesforce publishes | The subscriber connects to Pub/Sub API over TLS with an OAuth token | The subscriber's user has Read on the event object | Event fields have no field-level security. Keep restricted fields out, or turn on event bus encryption from [encryption.md](encryption.md). |
| Platform event that the remote side publishes | The client publishes over an API with OAuth | The client's user has Create on the event object | Validate the payload in the subscriber flow or trigger |
| Change Data Capture | The subscriber connects to Pub/Sub API over TLS with an OAuth token | View All Records on each object it receives, even on a channel with several objects. View All Data only for objects without View All Records, such as Task and Event, as [integration-user.md](integration-user.md) says | Sharing is ignored and field-level security applies. Turn on event bus encryption when fields are encrypted. |
| REST, SOAP, GraphQL, or Bulk API 2.0 call-in | TLS to the My Domain host. Optional inbound mutual TLS from `arc-sf-integration-auth`, which inbound Private Connect can't carry. | OAuth through the app that auth chose. Integration user with least privilege. Login IP ranges. | Reuse each access token until it expires, instead of logging in for every call |
| Apex REST or SOAP service | As the call-in | As the call-in, plus Apex class access | `with sharing` and user-mode queries. Validate every input. |
| Salesforce Connect | TLS through a Named Credential, or Private Connect | Object permissions on the external objects. A per-user principal when the remote system must apply each user's own access. | External object fields can't be encrypted in Salesforce |

## Transport options

| Need | Option | Notes |
|---|---|---|
| Encrypt traffic in transit | TLS. Salesforce accepts `tls-minimum-version` or later. | Outbound callouts use TLS 1.3 when the endpoint offers it, as `tls-13-outbound-callouts` says. |
| Both sides prove identity at the transport layer | Mutual TLS | `arc-sf-integration-auth` owns the certificates and setup. Record the need here and hand it over. |
| The remote firewall admits only Salesforce | Allowlist the IP ranges in Salesforce's published JSON file | Salesforce recommends mutual TLS over IP allowlists where it can work. For outbound callouts and outbound messages, an allowlist is still the practical control. The ranges change, so someone owns updating the firewall. |
| Traffic must not cross the public internet | Private Connect, AWS only | See [network-and-session.md](network-and-session.md) |
| Hide the remote server's address | Reverse proxy or API gateway in front of the remote service | The gateway also terminates mutual TLS and applies rate limits |
| Hide the client's address | Forward proxy on the client side | Give the proxy fixed egress addresses, which then become the login IP ranges |
| Keep data encrypted end to end, with keys only on premises | An encryption gateway encrypts fields before they reach Salesforce | Salesforce can't search, filter, or report on those fields. Prefer Shield Platform Encryption with customer-supplied keys when it meets the policy. |

## Message integrity in Apex

| Need | `Crypto` method | Algorithm |
|---|---|---|
| Detect tampering with a one-way hash | `generateDigest` | SHA-256, SHA-512, or a SHA3 variant. Don't use MD5 or SHA1. |
| Prove the sender with a shared secret | `generateMac` | `hmacSHA256` or stronger |
| Prove the sender with a private key, for non-repudiation | `signWithCertificate` or `sign` | RSA-SHA256 or stronger, or an ECDSA variant. The certificate comes from Certificate and Key Management. |
| Encrypt a payload field beyond TLS | `encryptWithManagedIV` | AES256 |

The HMAC key or signing certificate is a secret. Place it with [secrets.md](secrets.md).

## WS-Security requirement on a SOAP service

WSDL2Apex supports document literal wrapped WSDLs and generates no WS-Security headers. Apex callouts have no built-in WS-Security. Pick the first option the remote side accepts.

1. **A gateway adds WS-Security.** Middleware or an XML security gateway receives the plain SOAP call from Salesforce over mutual TLS. The gateway signs or adds the WS-Security header and forwards the call. The remote team or the middleware team builds the gateway.
2. **Transport security replaces message security.** The remote side accepts mutual TLS plus an IP allowlist instead of a WS-Security header. The message carries no password. Hand the mutual TLS setup to `arc-sf-integration-auth`.
3. **Last resort: hand-built envelope.** Apex builds the SOAP envelope with `HttpRequest` and adds the security header itself. You then own XML canonicalization, timestamps, and signing with `Crypto`. Record the maintenance cost and the reason the first two options failed.

## Sources

- Hyperforce network and TLS requirements: https://help.salesforce.com/s/articleView?id=000795010&language=en_US&type=1
- TLS 1.3 for outbound callouts: https://help.salesforce.com/s/articleView?id=release-notes.rn_security_other_tls1_3.htm&language=en_US&release=252&type=5
- Salesforce IP addresses and domains to allow: https://help.salesforce.com/s/articleView?id=000384438&language=en_US&type=1
- Alternatives to IP allowlisting on Hyperforce: https://help.salesforce.com/s/articleView?id=000394078&language=en_US&type=1
- Outbound message security: https://developer.salesforce.com/docs/platform/api/guide/sforce-api-om-outboundmessaging-security.html
- Outbound message client certificate: https://developer.salesforce.com/docs/platform/api/guide/sforce-api-om-outboundmessaging-setting-up.html
- Crypto class: https://developer.salesforce.com/docs/platform/apex-ref/references/apex-ref/apex-classes-restful-crypto.html
- WSDL2Apex: https://developer.salesforce.com/docs/platform/apex-dev/references/apex-dev/apex-callouts-wsdl2apex.html
- Change Data Capture field-level security: https://developer.salesforce.com/docs/platform/change-data-capture/guide/cdc-security-field.html
- Platform event permissions: https://developer.salesforce.com/docs/platform/platform-events/guide/platform-events-considerations.html
