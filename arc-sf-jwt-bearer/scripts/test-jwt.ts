#!/usr/bin/env node
/**
 * Exchanges a signed JWT for a Salesforce access token. Prints the instance URL and the
 * token's length, never the token.
 *
 *   SF_LOGIN_URL=https://test.salesforce.com SF_CLIENT_ID=... SF_USERNAME=... \
 *     SF_KEY_FILE=/tmp/sf_jwt_server.key node test-jwt.ts
 */
import { createPrivateKey } from "node:crypto";
import { NodeCrypto, NodeRuntime, NodeServices } from "@effect/platform-node";
import { Clock, Config, Console, Effect, FileSystem, Layer, Redacted, Runtime, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { Jwk, Jwt } from "effect/jose";

/** Ends the command with an exit code. Its message is already printed. */
class Stop extends Schema.TaggedError<Stop>()("Stop", { code: Schema.Int }) {
  override readonly [Runtime.errorExitCode] = this.code;
  override readonly [Runtime.errorReported] = false;
}
const stop = (code: number) => Effect.fail(new Stop({ code }));

const need = Effect.fnUntraced(function* (name: string) {
  const value = yield* Config.String(name).pipe(Config.withDefault(""));
  if (value === "") {
    yield* Console.error(`missing ${name}`);
    return yield* stop(2);
  }
  return value;
});

/** Reads the RSA key. `openssl genrsa` writes PKCS#1 or PKCS#8 depending on its version; both work. */
const readKey = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const pem = yield* fs.readFileString(file);
  const pkcs8 = yield* Effect.try({
    try: () => createPrivateKey(pem).export({ type: "pkcs8", format: "pem" }).toString(),
    catch: () => new Error(`${file} is not a private key in PEM format`),
  });
  return yield* Jwk.importPkcs8(Redacted.make(pkcs8), "RS256");
});

const Claims = Schema.Struct({ iss: Schema.String, sub: Schema.String, aud: Schema.String, exp: Schema.Int });
const Granted = Schema.Struct({ access_token: Schema.NonEmptyString, instance_url: Schema.String });

const exchange = Effect.gen(function* () {
  const loginUrl = yield* need("SF_LOGIN_URL"); // https://login.salesforce.com or https://test.salesforce.com
  const clientId = yield* need("SF_CLIENT_ID");
  const username = yield* need("SF_USERNAME");
  const key = yield* readKey(yield* need("SF_KEY_FILE"));

  const now = Math.floor((yield* Clock.currentTimeMillis) / 1000);
  const assertion = yield* Jwt.sign(Claims, { iss: clientId, sub: username, aud: loginUrl, exp: now + 300 }, key);

  const response = yield* HttpClientRequest.post(`${loginUrl}/services/oauth2/token`).pipe(
    HttpClientRequest.bodyUrlParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: Redacted.value(assertion),
    }),
    HttpClient.execute,
  );
  const answer = yield* response.json;
  if (!Schema.is(Granted)(answer)) {
    // An answer with a token but no instance URL must not put the token on the screen.
    yield* Console.log("FAILED:", JSON.stringify(answer, (k, v) => (k === "access_token" ? "(hidden)" : v), 2));
    return yield* stop(1);
  }
  yield* Console.log("SUCCESS: Connected to", answer.instance_url);
  yield* Console.log("Access token length:", answer.access_token.length);
});

exchange.pipe(
  Effect.catch((e) => (e instanceof Stop ? Effect.fail(e) : Console.log("ERROR:", e.message).pipe(Effect.andThen(stop(1))))),
  Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layerSignature, FetchHttpClient.layer)),
  NodeRuntime.runMain,
);
