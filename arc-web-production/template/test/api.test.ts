/**
 * Holds the mock and the real Worker to one contract: runs scripts/api-check.ts against
 * both, each on a free port. Run: node test/api.test.ts
 */
import { spawn, spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createServer } from "node:net"

const freePort = () => new Promise<number>((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const address = server.address()
    server.close(() => resolve(typeof address === "object" && address !== null ? address.port : 0))
  })
})

const sockets = /WebSocketPair|acceptWebSocket/.test(readFileSync(new URL("../cloudflare/worker.ts", import.meta.url), "utf8"))
for (const script of ["mock-api.ts", "worker-node.ts"]) {
  if (script === "worker-node.ts" && sockets) {
    console.log("NOT_RUN api: Node can't run a Worker with WebSockets; run `npm run api:check` against `npm run cf:dev`")
    continue
  }
  const port = String(await freePort())
  const at = (name: string) => new URL(`../scripts/${name}`, import.meta.url).pathname
  const child = spawn(process.execPath, [at(script)], { env: { ...process.env, PORT: port }, stdio: ["ignore", "pipe", "inherit"] })
  const exited = new Promise<"exited">((resolve) => child.once("exit", () => resolve("exited")))
  const ready = new Promise<"ready">((resolve) => child.stdout.once("data", () => resolve("ready")))
  const state = await Promise.race([ready, exited])
  const check = state === "ready" ? spawnSync(process.execPath, [at("api-check.ts"), `http://127.0.0.1:${port}`], { encoding: "utf8" }) : undefined
  child.kill()
  if (check?.status !== 0) {
    console.error(`FAIL api contract: scripts/${script}\n${check?.stderr ?? "it exited before it listened"}`)
    process.exit(1)
  }
  console.log(`ok  api: scripts/${script} keeps the contract`)
}
