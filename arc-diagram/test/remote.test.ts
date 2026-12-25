import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "cli.ts");
const TODAY = "flowchart LR\n  A[Web] --> B[API]\n";
const PROPOSED = "flowchart LR\n  A[Web] --> B[API]\n  B --> Q[[Queue]]\n";

/** Stands in for arc-diagram-web: `src/server/api.ts` there is the real one. */
interface Call {
  readonly what: string;
  readonly token: string | undefined;
  readonly body: Record<string, unknown>;
}
let calls: Array<Call>;
let answers: (call: Call) => readonly [status: number, body: unknown];
let server: Server;
let dir: string;

const bodyOf = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
  let text = "";
  for await (const chunk of req) text += String(chunk);
  return text === "" ? {} : JSON.parse(text);
};

beforeEach(async () => {
  calls = [];
  dir = mkdtempSync(join(tmpdir(), "arc-diagram-remote-"));
  writeFileSync(join(dir, "today.mmd"), TODAY);
  writeFileSync(join(dir, "next.mmd"), PROPOSED);
  server = createServer((req, res) => {
    void bodyOf(req).then((body) => {
      const call = { what: `${req.method} ${req.url}`, token: req.headers.authorization, body };
      calls.push(call);
      const [status, answer] = answers(call);
      res.writeHead(status, { "content-type": "application/json" }).end(typeof answer === "string" ? answer : JSON.stringify(answer));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});
afterEach(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const origin = (): string => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const run = (...args: ReadonlyArray<string>) =>
  new Promise<{ readonly code: number | null; readonly out: string; readonly err: string }>((done) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd: dir,
      env: { ...process.env, XDG_STATE_HOME: join(dir, "state"), ARC_DIAGRAM_SERVER: origin() },
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.stderr.on("data", (d) => (err += String(d)));
    child.on("close", (code) => done({ code, out, err }));
  });
const review = (...more: ReadonlyArray<string>) => run("review", "today.mmd", "--proposed", "next.mmd", "--from", "Claude", ...more);
const file = (name: string): string => readFileSync(join(dir, name), "utf8");
const made = { id: "abc", token: "secret", url: "https://elsewhere.example/r/abc" };
const answer = (source: string, message = "Kept:\n  Add Queue") => ({ decision: { source, message, kept: 1, dropped: 0 } });

describe("arc-diagram review", () => {
  it("asks, waits for the answer, saves what was kept and says why", async () => {
    let asked = 0;
    answers = ({ what }) => (what === "POST /api/reviews" ? [201, made] : ++asked === 1 ? [200, { decision: null }] : [200, answer(PROPOSED)]);
    const { code, out } = await review();
    assert.equal(code, 0);
    assert.deepEqual(calls[0]!.body, { file: "today.mmd", from: "Claude", before: TODAY, after: PROPOSED, theme: "arc" });
    assert.deepEqual(calls.slice(1).map((c) => [c.what, c.token]), Array(2).fill(["GET /api/reviews/abc/decision", "Bearer secret"]));
    // The address is on the server that was asked, whatever that server says
    assert.ok(out.startsWith(`Review: ${origin()}/r/abc\n`));
    assert.ok(out.includes("Kept:\n  Add Queue"));
    assert.equal(file("today.mmd"), PROPOSED);
  });

  it("goes on with the same review when it is run again, and lets no one else read its token", async () => {
    answers = ({ what }) => (what === "POST /api/reviews" ? [201, made] : [200, { decision: null }]);
    assert.equal((await review("--wait", "0")).code, 0);
    const [saved] = readdirSync(join(dir, "state", "arc-diagram"));
    assert.equal(statSync(join(dir, "state", "arc-diagram", saved!)).mode & 0o777, 0o600);
    const waited = await review("--wait", "0.001");
    assert.equal(waited.code, 1);
    assert.match(waited.err, /^No answer yet\. Run the same command again/);
    answers = () => [200, answer(PROPOSED)];
    assert.equal((await review()).code, 0);
    assert.equal(calls.filter((c) => c.what.startsWith("POST")).length, 1);
    assert.deepEqual(readdirSync(join(dir, "state", "arc-diagram")), []);
  });

  it("asks again when the review has run out, and rides out a server that is briefly down", async () => {
    answers = ({ what }) => (what === "POST /api/reviews" ? [201, made] : [404, { error: "gone" }]);
    await review("--wait", "0");
    let down = true;
    answers = ({ what, token }) => {
      if (what === "POST /api/reviews") return [201, { ...made, token: "new" }];
      if (token !== "Bearer new") return [404, { error: "gone" }];
      if (!down) return [200, answer(PROPOSED)];
      down = false;
      return [503, "<html>busy</html>"];
    };
    assert.equal((await review()).code, 0);
    assert.equal(file("today.mmd"), PROPOSED);
  });

  it("never writes over a file that changed meanwhile, and writes nothing when nothing is kept", async () => {
    answers = ({ what }) => {
      if (what === "POST /api/reviews") return [201, made];
      writeFileSync(join(dir, "today.mmd"), "flowchart LR\n  Mine\n");
      return [200, answer(PROPOSED)];
    };
    const { out } = await review();
    assert.match(out, /today\.mmd changed during the review.*today\.reviewed\.mmd/);
    assert.equal(file("today.mmd"), "flowchart LR\n  Mine\n");
    assert.equal(file("today.reviewed.mmd"), PROPOSED);

    answers = ({ what }) => (what === "POST /api/reviews" ? [201, made] : [200, answer("", "Dropped:\n  A new diagram")]);
    const fresh = await run("review", "new.mmd", "--proposed", "next.mmd");
    assert.equal(calls.findLast((c) => c.what.startsWith("POST"))!.body["before"], "");
    assert.match(fresh.out, /Nothing was kept, so new\.mmd was not written\.\n\nDropped:/);
    assert.ok(!readdirSync(dir).includes("new.mmd"));
  });

  it("sends nothing that doesn't draw, and nothing over an open connection", async () => {
    answers = () => [201, made];
    writeFileSync(join(dir, "next.mmd"), "flowchart LR\n  A[");
    const broken = await review();
    assert.equal(broken.code, 1);
    assert.match(broken.err, /^Error at line 2/);
    writeFileSync(join(dir, "next.mmd"), PROPOSED);
    const open = await review("--server", "http://example.com");
    assert.equal(open.code, 1);
    assert.match(open.err, /has to be an https address/);
    assert.deepEqual(calls, []);
  });
});

describe("arc-diagram link", () => {
  it("makes one link for a file, updates it from then on, and deletes it", async () => {
    answers = ({ what }) => (what === "POST /api/links" ? [201, { ...made, url: "x" }] : [200, {}]);
    const first = await run("link", "today.mmd", "--theme", "chalk", "--mode", "auto");
    const url = `${origin()}/d/abc`;
    assert.equal(first.out, `Link: ${url}\nREADME: [![Web → API flow](${url}.svg)](${url})\n`);
    const { svg, png, text, ...body } = calls[0]!.body as Record<string, string>;
    assert.deepEqual(body, { title: "Web → API flow", description: "Flowchart of 2 nodes and 1 edge.", source: TODAY, theme: "chalk", mode: "auto" });
    assert.match(svg!, /^<svg[\s\S]*prefers-color-scheme: dark/);
    assert.equal(Buffer.from(png!, "base64").subarray(1, 4).toString(), "PNG");
    assert.match(text!, /│ Web ├─+►│ API │/);

    assert.match((await run("link", "today.mmd")).out, /^Updated: /);
    assert.match((await run("link", "today.mmd", "--delete")).out, /^Deleted /);
    assert.deepEqual(calls.slice(1).map((c) => [c.what, c.token]), [
      ["PUT /api/links/abc", "Bearer secret"],
      ["DELETE /api/links/abc", "Bearer secret"],
    ]);
    assert.match((await run("link", "today.mmd", "--delete")).out, /^No link was made/);
  });

  it("makes a new link when the old one was deleted elsewhere, and explains a server that can't take links", async () => {
    answers = ({ what }) => (what === "POST /api/links" ? [201, made] : [404, { error: "gone" }]);
    await run("link", "today.mmd");
    assert.match((await run("link", "today.mmd")).out, /^Link: /);
    answers = () => [200, "<!doctype html>"];
    const old = await run("link", "today.mmd");
    assert.equal(old.code, 1);
    assert.match(old.err, /doesn't take links and reviews/);
  });
});
