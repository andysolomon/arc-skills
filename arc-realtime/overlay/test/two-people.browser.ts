/**
 * arc-realtime: the two-person check, in a real browser. Not part of `npm test`: it needs a
 * running app, a Chromium and the playwright-core package.
 *
 *   npm install --save-exact --save-dev playwright-core@1.65.1
 *   CHROME_PATH=/usr/bin/chromium node test/two-people.browser.ts http://127.0.0.1:5173
 *
 * Point it at `npm run dev` (with `npm run mock`) or at `npm run cf:dev`. Two browser
 * contexts are two people: they share no cookies, storage or sockets. It adds two notes, so
 * run it on local or test data only.
 *
 * playwright-core is not an app dependency: it is loaded when this runs, so the app's
 * typecheck and build never need it. The types below are the parts of its API used here.
 */
import assert from "node:assert/strict"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect } from "effect"
import { Argument, CliConfig, CliError, CliOutput, Command } from "effect/cli"

interface Locator {
  waitFor(options?: { readonly timeout?: number }): Promise<void>
  fill(text: string): Promise<void>
  click(): Promise<void>
  count(): Promise<number>
  filter(options: { readonly hasText: string }): Locator
}
interface Page {
  goto(url: string): Promise<unknown>
  getByRole(role: string, options?: { readonly name?: string }): Locator
  getByText(text: string): Locator
  evaluate<R>(pageFunction: () => R): Promise<R>
  waitForResponse(predicate: (response: { url(): string; status(): number; request(): { method(): string } }) => boolean): Promise<unknown>
  on(event: "request", handler: (request: { url(): string }) => void): void
}
interface BrowserContext {
  addInitScript(script: () => void): Promise<void>
  newPage(): Promise<Page>
  setOffline(offline: boolean): Promise<void>
  close(): Promise<void>
}
interface Browser {
  newContext(options: { readonly viewport: { readonly width: number; readonly height: number } }): Promise<BrowserContext>
  close(): Promise<void>
}
interface Chromium {
  launch(options: { readonly executablePath: string }): Promise<Browser>
}

const run = async (browser: Browser, base: string): Promise<void> => {
  const person = async (viewport: { readonly width: number; readonly height: number }) => {
    const context = await browser.newContext({ viewport })
    // Keep a handle on every room socket the page opens, so the test can drop one the way a network would.
    await context.addInitScript(() => {
      const room = window as unknown as { __roomSockets: Array<WebSocket> }
      const sockets: Array<WebSocket> = (room.__roomSockets = [])
      window.WebSocket = class extends WebSocket {
        constructor(...args: ConstructorParameters<typeof WebSocket>) {
          super(...args)
          if (String(args[0]).endsWith("/api/room")) sockets.push(this)
        }
      }
    })
    const page = await context.newPage()
    await page.goto(base)
    return { context, page }
  }
  const status = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text }).waitFor()
  /** Adds a note and waits for the server's 200. The "saved" badge is not waited on: the next list load removes it. */
  const add = async (page: Page, text: string) => {
    await page.getByRole("textbox", { name: "Note" }).fill(text)
    const stored = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/notes" && response.request().method() === "POST" && response.status() === 200)
    await page.getByRole("button", { name: "Add" }).click()
    await stored
  }

  const a = await person({ width: 1280, height: 800 })
  const b = await person({ width: 390, height: 844 })
  await Promise.all([status(a.page, "Live"), status(b.page, "Live")])
  await Promise.all([a.page.getByText("2 people are here.").waitFor(), b.page.getByText("2 people are here.").waitFor()])
  console.log("ok  browser: both people are live, and each sees 2 people here")

  // A note added by one person shows for the other with no reload and no list request.
  let listLoads = 0
  b.page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/notes") listLoads++
  })
  const first = `first note ${Date.now()}`
  await add(a.page, first)
  await b.page.getByText(first).waitFor({ timeout: 3000 })
  assert.equal(listLoads, 0, "the note reached the second person over the socket, not through a list load")
  console.log("ok  browser: a note added by one person appears for the other, delivered by the socket")

  const sideways = await b.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert.ok(sideways <= 0, `no sideways scroll at 390 px (overflow ${sideways}px)`)
  console.log("ok  browser: no sideways scroll at 390 px")

  // WebRTC: the handshake goes through the room socket, then one message goes browser to browser.
  await a.page.getByRole("button", { name: "Connect directly" }).click()
  await Promise.all([a.page.getByText("Direct link open.").waitFor(), b.page.getByText("Direct link open.").waitFor()])
  await a.page.getByRole("button", { name: "Wave" }).click()
  await b.page.getByText("Waves sent 0, received 1.").waitFor()
  await a.page.getByText("Waves sent 1, received 0.").waitFor()
  console.log("ok  browser: a data channel opened between the two pages and carried one message")

  // The second person's network goes away: the socket drops, the last notes stay on screen.
  await b.context.setOffline(true)
  await b.page.evaluate(() => (window as unknown as { __roomSockets: Array<WebSocket> }).__roomSockets.forEach((socket) => socket.close()))
  await status(b.page, "Reconnecting…")
  await b.page.getByText(first).waitFor()
  // A note is stored while they are away. A write is HTTP, so it never depended on a socket.
  const second = `second note ${Date.now()}`
  await add(a.page, second)
  assert.equal(await b.page.getByText(second).count(), 0, "the second person has not seen the note yet")
  // Back online: the backoff dials again, the welcome frame starts a list load, the note is there.
  await b.context.setOffline(false)
  await status(b.page, "Live")
  await b.page.getByText(second).waitFor({ timeout: 3000 })
  await b.page.getByText("2 people are here.").waitFor()
  console.log("ok  browser: after a drop the status says Reconnecting, the list stays, and the reconnect catches up")

  // Leaving is seen by the other person.
  await a.context.close()
  await b.page.getByText("Only you are here.").waitFor()
  console.log("ok  browser: when one person leaves, the other sees the count drop")
}

const USAGE = "usage: CHROME_PATH=<chromium> node test/two-people.browser.ts [<app url>]"

const command = Command.make(
  "two-people.browser.ts",
  { url: Argument.String("app url").pipe(Argument.optional, Argument.withDescription("The running app (default: http://127.0.0.1:5173)")) },
  Effect.fnUntraced(function* ({ url }) {
    const executablePath = process.env.CHROME_PATH
    if (!executablePath) {
      yield* Console.error("set CHROME_PATH to a Chromium or Chrome binary")
      process.exitCode = 1
      return
    }
    // The package is not in the app until the browser test is wanted: say how to add it.
    const name = "playwright-core"
    const loaded = yield* Effect.tryPromise({
      try: (): Promise<{ readonly chromium: Chromium }> => import(name),
      catch: (error) => error,
    }).pipe(Effect.catch((error) => ((error as { readonly code?: unknown }).code === "ERR_MODULE_NOT_FOUND" ? Effect.succeed(undefined) : Effect.die(error))))
    if (loaded === undefined) {
      yield* Console.error("playwright-core is not installed. Run: npm install --save-exact --save-dev playwright-core@1.65.1")
      process.exitCode = 1
      return
    }
    // The browser closes when the test ends, fails or is interrupted with Ctrl-C.
    yield* Effect.scoped(
      Effect.gen(function* () {
        const browser = yield* Effect.acquireRelease(
          Effect.promise(() => loaded.chromium.launch({ executablePath })),
          (launched) => Effect.promise(() => launched.close()),
        )
        yield* Effect.promise(() => run(browser, url._tag === "Some" ? url.value : "http://127.0.0.1:5173"))
      }),
    )
  }),
).pipe(Command.withDescription("The two-person check, in a real browser"))

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(
    // A command line error prints the usage line and the reason, with exit code 2, not the page of help.
    Effect.catch((e) =>
      CliError.isCliError(e) && e._tag === "ShowHelp" && e.errors[0] !== undefined
        ? Console.error(`${USAGE}\n${e.errors[0]._tag === "UnrecognizedOption" ? `unknown option ${e.errors[0].option}` : e.errors[0].message}`).pipe(
            Effect.andThen(Effect.sync(() => { process.exitCode = 2 })),
          )
        : Effect.fail(e),
    ),
    // The built-in flags are off, and the presenter stays quiet: the script prints its own usage line.
    Effect.provide(CliConfig.layer({ builtIns: [] })),
    Effect.provide(CliOutput.layerPresenter({ present: (event) => (event._tag === "InvalidInvocation" ? Effect.void : CliOutput.defaultPresenter.present(event)) })),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  )
}
