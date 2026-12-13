# Troubleshooting the token exchange

| Error | Cause | Fix |
|-------|-------|-----|
| `invalid_grant: user hasn't approved this consumer` | Integration user not pre-authorized | Edit Connected App policies, set "Admin approved users are pre-authorized", add profile/permission set |
| `invalid_grant: authentication failure` | Wrong client ID, username, or private key | Verify all three values match the Connected App and target org |
| `invalid_client_id` | Consumer Key doesn't match any Connected App | Copy the Consumer Key from the Connected App detail page |
| `invalid_grant: IP restricted` | Login IP ranges enforced on profile | Add the server's IP to the profile's Login IP Ranges, or remove IP restrictions for the integration profile |
| PEM parsing error | Private key format corrupted | Ensure `-----BEGIN PRIVATE KEY-----` header is present, newlines are correct |

## What the assertion holds

`header.payload.signature`, each part base64url encoded:

- header: `{ "alg": "RS256" }`
- payload: `{ "iss": clientId, "sub": username, "aud": loginUrl, "exp": now + 300 }`
- signature: RS256 over `header.payload` with the private key

`aud` is `https://login.salesforce.com` for production and `https://test.salesforce.com` for sandboxes.
