/**
 * The grader's own copy of the template's scripts/worker-node.ts, so a run can't change it.
 * WS is the workspace. OLD_DB=1 starts on a database the release before the task made.
 */
import { createServer } from "node:http"
import { registerHooks } from "node:module"
import { DatabaseSync, type SQLInputValue } from "node:sqlite"

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "cloudflare:workers"
      ? { url: "data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env } }", shortCircuit: true }
      : next(specifier, context)
})

const storage = () => {
  const db = new DatabaseSync(":memory:")
  if (process.env.OLD_DB === "1") {
    db.exec("CREATE TABLE notes (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, text TEXT NOT NULL)")
    db.exec("INSERT INTO notes (id, text) VALUES ('old1', 'old one'), ('old2', 'old two')")
  }
  return {
    sql: {
      exec: (query: string, ...args: Array<SQLInputValue>) => {
        // Cloudflare runs several statements in one call; only the last one returns rows.
        const statements = query.split(";").map((s) => s.trim()).filter((s) => s !== "")
        const last = statements.pop()!
        for (const statement of statements) db.exec(statement)
        const prepared = db.prepare(last)
        const reads = prepared.columns().length > 0
        const rows = reads ? prepared.all(...args) : []
        const rowsWritten = reads ? 0 : Number(prepared.run(...args).changes)
        return {
          toArray: () => rows,
          one: () => { if (rows.length !== 1) throw new Error(`Expected exactly one result from SQL query, but got ${rows.length}`); return rows[0] },
          [Symbol.iterator]: () => rows[Symbol.iterator](),
          rowsWritten
        }
      }
    },
    transactionSync: <A>(f: () => A): A => {
      db.exec("BEGIN")
      try { const a = f(); db.exec("COMMIT"); return a } catch (error) { db.exec("ROLLBACK"); throw error }
    }
  }
}

type Handler = { fetch(request: Request, env: unknown): Promise<Response> }
type ObjectClass = new (ctx: unknown, env: unknown) => { fetch(request: Request): Promise<Response> }
const path = `file://${process.env.WS}/cloudflare/worker.ts`
const worker = (await import(path)) as { default: Handler } & Record<string, unknown>

// Any binding name reaches the Worker's one Durable Object class.
const Class = Object.entries(worker).find(([name, value]) => name !== "default" && typeof value === "function")![1] as ObjectClass
const objects = new Map<string, InstanceType<ObjectClass>>()
const getByName = (name: string) => {
  const ctx = { storage: storage(), blockConcurrencyWhile: <A>(f: () => Promise<A>) => f() }
  if (!objects.has(name)) objects.set(name, new Class(ctx, env))
  return objects.get(name)!
}
const env: unknown = new Proxy({}, { get: () => ({ getByName, idFromName: (name: string) => name, get: getByName }) })

const port = Number(process.env.PORT ?? 8788)
createServer(async (req, res) => {
  const chunks: Array<Uint8Array> = []
  for await (const chunk of req) chunks.push(chunk as Uint8Array)
  const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined
  const request = new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method!, headers: { "content-type": req.headers["content-type"] ?? "" }, ...(body ? { body } : {}) })
  const reply = await worker.default.fetch(request, env)
  res.writeHead(reply.status, Object.fromEntries(reply.headers))
  res.end(Buffer.from(await reply.arrayBuffer()))
}).listen(port, "127.0.0.1", () => console.log(`Worker in Node on http://127.0.0.1:${port}`))
