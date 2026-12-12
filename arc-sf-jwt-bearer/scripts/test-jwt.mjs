#!/usr/bin/env node
// Exchanges a signed JWT for a Salesforce access token. Prints the instance URL and the
// token's length, never the token.
//
//   SF_LOGIN_URL=https://test.salesforce.com SF_CLIENT_ID=... SF_USERNAME=... \
//     SF_KEY_FILE=/tmp/sf_jwt_server.key node test-jwt.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';

const need = (name) => {
  if (!process.env[name]) { console.error(`missing ${name}`); process.exit(2); }
  return process.env[name];
};

const loginUrl = need('SF_LOGIN_URL'); // https://login.salesforce.com or https://test.salesforce.com
const clientId = need('SF_CLIENT_ID');
const username = need('SF_USERNAME');
const privateKey = fs.readFileSync(need('SF_KEY_FILE'), 'utf8');

// Build JWT assertion
const header = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const payload = Buffer.from(JSON.stringify({
  iss: clientId,
  sub: username,
  aud: loginUrl,
  exp: now + 300
})).toString('base64url');

const signingInput = `${header}.${payload}`;
const sign = crypto.createSign('RSA-SHA256');
sign.update(signingInput);
const signature = sign.sign(privateKey, 'base64url');
const assertion = `${signingInput}.${signature}`;

// Exchange assertion for access token
const body = new URLSearchParams({
  grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
  assertion
});

fetch(`${loginUrl}/services/oauth2/token`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: body.toString()
}).then(r => r.json()).then(d => {
  if (d.access_token) {
    console.log('SUCCESS: Connected to', d.instance_url);
    console.log('Access token length:', d.access_token.length);
  } else {
    console.log('FAILED:', JSON.stringify(d, null, 2));
    process.exitCode = 1;
  }
}).catch(e => { console.log('ERROR:', e.message); process.exitCode = 1; });
