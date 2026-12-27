/** Runs test-jwt.ts against a stand-in for Salesforce on this machine, which checks the signature. */
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import { NodeHttpServer, NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Layer, Path, Stream } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { ChildProcess } from "effect/process";
import { createServer } from "node:http";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const TOKEN = "00Dxx-secret-token";
type Seen = { type: string; grant: string; signed: boolean; header: unknown; claims: Record<string, unknown> };

/** Runs the script. `answer` is what the stand-in replies; null means nothing listens there. */
const run = (answer: string | null, env: Record<string, string> = {}, format: "pkcs1" | "pkcs8" | "bad" = "pkcs8") =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const seen: Array<Seen> = [];
    const file = path.join(yield* fs.makeTempDirectoryScoped(), "server.key");
    yield* fs.writeFileString(file, format === "bad" ? "not a key" : privateKey.export({ type: format, format: "pem" }).toString());

    yield* HttpServer.serveEffect(
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const body = new URLSearchParams(yield* request.text);
        const [h = "", p = "", s = ""] = (body.get("assertion") ?? "").split(".");
        const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());
        seen.push({
          type: `${request.method} ${request.url} ${request.headers["content-type"]}`,
          grant: body.get("grant_type") ?? "",
          signed: verify("RSA-SHA256", Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s, "base64url")),
          header: decode(h),
          claims: decode(p),
        });
        return HttpServerResponse.text(answer ?? "", { contentType: "application/json" });
      }),
    );
    const { address } = yield* HttpServer.HttpServer;
    if (address._tag === "UnixPathAddress") return assert.fail("no port");
    const login = `http://127.0.0.1:${answer === null ? 1 : address.port}`;

    const child = yield* ChildProcess.make(process.execPath, [path.resolve("scripts/test-jwt.ts")], {
      extendEnv: true,
      env: { SF_LOGIN_URL: login, SF_CLIENT_ID: "consumer-key", SF_USERNAME: "user@example.com", SF_KEY_FILE: file, ...env },
      stdin: "ignore",
    });
    const [out, err, code] = yield* Effect.all(
      [Stream.mkString(Stream.decodeText(child.stdout)), Stream.mkString(Stream.decodeText(child.stderr)), child.exitCode],
      { concurrency: 3 },
    );
    return { out, err, code: Number(code), seen, login };
  }).pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(NodeHttpServer.layer(() => createServer(), { port: 0, host: "127.0.0.1" }), NodeServices.layer)),
    Effect.runPromise,
  );

const granted = JSON.stringify({ access_token: TOKEN, instance_url: "https://acme.my.salesforce.com" });

for (const format of ["pkcs8", "pkcs1"] as const) {
  test(`signs with a ${format} key and reports the org, not the token`, async () => {
    const r = await run(granted, {}, format);
    assert.equal(r.out, `SUCCESS: Connected to https://acme.my.salesforce.com\nAccess token length: ${TOKEN.length}\n`);
    assert.equal(r.err, "");
    assert.equal(r.code, 0);
    const [sent] = r.seen;
    assert.ok(sent);
    assert.match(sent.type, /^POST \/services\/oauth2\/token application\/x-www-form-urlencoded/);
    assert.equal(sent.grant, "urn:ietf:params:oauth:grant-type:jwt-bearer");
    assert.equal(sent.signed, true);
    assert.deepEqual(sent.header, { alg: "RS256" });
    const { exp, ...claims } = sent.claims;
    assert.deepEqual(claims, { iss: "consumer-key", sub: "user@example.com", aud: r.login });
    const left = Number(exp) - Date.now() / 1000;
    assert.ok(left > 200 && left <= 300, `expires in ${left} s`);
  });
}

test("prints Salesforce's error and exits 1", async () => {
  const answer = { error: "invalid_grant", error_description: "user hasn't approved this consumer" };
  const r = await run(JSON.stringify(answer));
  assert.equal(r.out, `FAILED: ${JSON.stringify(answer, null, 2)}\n`);
  assert.equal(r.code, 1);
});

test("hides a token that comes without an instance URL", async () => {
  const r = await run(JSON.stringify({ access_token: TOKEN }));
  assert.match(r.out, /^FAILED:/);
  assert.ok(!(r.out + r.err).includes(TOKEN));
  assert.equal(r.code, 1);
});

test("reports a login URL that doesn't answer, an answer that isn't JSON, and a bad key", async () => {
  for (const r of [await run(null), await run("<html>"), await run(granted, {}, "bad"), await run(granted, { SF_KEY_FILE: "/nowhere.key" })]) {
    assert.match(r.out, /^ERROR: \S/);
    assert.equal(r.code, 1);
    assert.ok(!(r.out + r.err).includes("assertion"));
  }
});

test("names a missing setting and exits 2", async () => {
  for (const name of ["SF_LOGIN_URL", "SF_CLIENT_ID", "SF_USERNAME", "SF_KEY_FILE"]) {
    const r = await run(granted, { [name]: "" });
    assert.equal(r.err, `missing ${name}\n`);
    assert.equal(r.code, 2);
    assert.equal(r.seen.length, 0);
  }
});
