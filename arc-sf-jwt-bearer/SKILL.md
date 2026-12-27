---
name: arc-sf-jwt-bearer
description: Sets up and tests Salesforce JWT auth.
disable-model-invocation: true
---

# Salesforce JWT Bearer Flow

Set up server-to-server auth: a keypair, an app that trusts it, and a token exchange that works. The leading word is **tested**: no credential is stored before the exchange has succeeded.

`<skill-dir>` is this skill's folder. To fix a failing flow that is already set up, start at step 5.

**Not for:** choosing which OAuth flow to use (`arc-sf-integration-auth`).

**Handoffs:** arc skills are manual-only, so the Skill tool refuses them. When a step here hands work to another arc skill, read `../<skill>/SKILL.md` and follow it: starting this skill is the user's go-ahead for that. For work outside this skill, name the skill and let the user start it.

## Steps

1. **Name the org.** Run `sf org list`. If it isn't there, `sf org login web --instance-url https://<instance>.my.salesforce.com --alias <alias>`. Ask when more than one fits. Completion: the alias, the login URL (`https://login.salesforce.com`, or `https://test.salesforce.com` for a sandbox) and the integration username are stated.

2. **Generate the keypair**, a separate one for each environment:

   ```bash
   umask 077
   openssl genrsa -out /tmp/sf_jwt_server.key 2048
   openssl req -new -x509 -key /tmp/sf_jwt_server.key -out /tmp/sf_jwt_server.crt \
     -days 730 -subj "/CN=<app-name>/O=<org-name>/C=US"
   ```

   The `.key` is the private key and never enters version control. The `.crt` goes to Salesforce. Completion: both files exist, and the reply gives the certificate's expiry date so it can be rotated in time.

3. **Have the user create and pre-authorize the app.** Give them the steps in [CONNECTED_APP.md](CONNECTED_APP.md) and wait. Completion: the user has returned the Consumer Key and says the integration user is pre-authorized.

4. **Assign the permission set:** `sf org assign permset --name <PermissionSetName> --on-behalf-of <integration-username> --target-org <alias>`. Without `--on-behalf-of` it goes to the admin the alias is logged in as. In production use a dedicated integration permission set, not System Administrator. Completion: the command reports the assignment for the integration username.

5. **Test the exchange:**

   ```bash
   SF_LOGIN_URL=<login-url> SF_CLIENT_ID=<consumer-key> SF_USERNAME=<username> \
     SF_KEY_FILE=/tmp/sf_jwt_server.key node <skill-dir>/scripts/test-jwt.ts
   ```

   It needs Node 24.2 or newer. When the skill's `node_modules` folder is missing, run `npm install` in `<skill-dir>` once.

   If it fails, look the error up in [TROUBLESHOOTING.md](TROUBLESHOOTING.md), fix it and run it again. Completion: the script prints `SUCCESS` with the instance URL.

6. **Store the credentials** where the app runs, with the commands in [STORE_CREDENTIALS.md](STORE_CREDENTIALS.md). Completion: `SF_LOGIN_URL`, `SF_CLIENT_ID`, `SF_USERNAME` and `SF_PRIVATE_KEY` are listed in each target environment.

7. **Clean up:** `rm -f /tmp/sf_jwt_server.key /tmp/sf_jwt_server.crt`. Completion: neither file exists, and the key was never printed in the reply.
