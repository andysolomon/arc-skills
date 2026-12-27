#!/usr/bin/env node
// Opens a page in headless Chromium and checks what the static lint can't see: at 320, 390
// and 728 px, in light and dark, with every entrance finished.
//
//   node check-layout.ts <page.html> [--shots <dir>]
//
// FAIL  the page scrolls sideways; a child overflows its bordered box; a kit class is used
//       without its CSS from components.html; text is cut off by its own box; HTML text on a solid
//       background is under 4.5:1 (3:1 when large); text renders under 9 px; a page error.
// note  a diagram is wider than a phone, so its reader has to scroll it sideways.
// --shots writes <width>-<scheme>.png, full page, for you to look at.
// Uses CHROME_PATH, else chromium or google-chrome on PATH. With no browser it prints
// NOT_RUN and exits 3. It speaks the DevTools protocol over Node's WebSocket, and needs the
// skill's packages: run `npm install` in the skill folder once.
// Exits 0 on pass, 1 on FAIL, 2 on bad usage.
import { Console, Deferred, Effect, FileSystem, Path, Schedule, Stream } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { findBrowser, main, markFailed, stop } from "./lib.ts";

const USAGE = "usage: check-layout.ts <page.html> [--shots <dir>]";

/** The classes the kit styles, so a block pasted without its CSS is caught. */
export const kitClasses = (kit: string): ReadonlyArray<string> =>
  [...new Set([...kit.split("</style>")[0]!.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([a-z][\w-]*)(?=[^{}]*\{)/g)].map((m) => m[1]!))];

/** Runs in the page. Returns the problems it can measure there. */
const measure = (kit: ReadonlyArray<string>): Array<string> => {
  const out: Array<string> = [];
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  const bare = kit.filter((c) => document.querySelector(`body .${c}`) && !new RegExp(`\\.${c}(?![\\w-])`).test(css));
  if (bare.length) out.push(`no CSS on the page for ${bare.map((c) => `.${c}`).join(', ')}: copy the block's CSS from components.html`);
  for (const w of document.querySelectorAll('.dd-wrap')) if (innerWidth < 400 && w.scrollWidth > w.clientWidth + 1) out.push('note: a diagram is wider than a phone; draw it top to bottom as .dd.tall if it can fold');
  const name = (el: Element) => `<${el.tagName.toLowerCase()}${el.classList?.length ? `.${[...el.classList].join('.')}` : ''}> "${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const wide = document.documentElement.scrollWidth - innerWidth;
  if (wide > 0) {
    const inScroller = (el: Element) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; return false; };
    const over = (e: Element | null) => e !== null && e.getBoundingClientRect().right > innerWidth + 1;
    // Where each overflow starts: an element over the edge inside a parent that isn't.
    const from = [...document.body.querySelectorAll('*')].filter((e) => over(e) && !over(e.parentElement) && !inScroller(e));
    out.push(`scrolls sideways by ${wide}px${from.length ? `, from ${from.slice(0, 4).map(name).join(', ')}` : ''}`);
  }
  const inScrollerUntil = (el: Element, stop: Element) => {
    for (let p = el.parentElement; p && p !== stop; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true;
    return false;
  };
  for (const box of document.body.querySelectorAll('*')) {
    if ((box as SVGElement).ownerSVGElement) continue;
    const bs = getComputedStyle(box);
    if (bs.overflowX !== 'visible' || !/^(block|grid|flex|flow-root)$/.test(bs.display)) continue;
    if (parseFloat(bs.borderRightWidth) < 0.5 || bs.borderRightStyle === 'none') continue;
    const br = box.getBoundingClientRect();
    if (br.width < 40 || br.height < 10) continue;
    const limit = br.right - parseFloat(bs.borderRightWidth) - parseFloat(bs.paddingRight);
    for (const child of box.querySelectorAll('*')) {
      if ((child as SVGElement).ownerSVGElement) continue;
      const cs = getComputedStyle(child);
      if (cs.position === 'absolute' || cs.position === 'fixed' || parseFloat(cs.marginRight) < 0) continue;
      if (inScrollerUntil(child, box)) continue;
      const cr = child.getBoundingClientRect();
      if (cr.width < 2 || cr.height < 2) continue;
      if (cr.right > limit + 2) {
        out.push(`overflows its box by ${Math.round(cr.right - limit)}px: ${name(child)} inside ${name(box)}`);
        break;
      }
    }
  }
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgba = (c: string): Array<number> => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0]!, d[1]!, d[2]!, d[3]! / 255]; };
  const over = (a: Array<number>, b: Array<number>) => [0, 1, 2].map((k) => a[k]! * a[3]! + b[k]! * (1 - a[3]!)).concat(1);
  const lum = (c: Array<number>) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
  const ground = (el: Element): Array<number> | null => { // the solid colour behind el, or null when an image, a gradient or opacity makes it unknown
    const stack: Array<Array<number>> = [];
    for (let p: Element | null = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.backgroundImage !== 'none' || Number(s.opacity) < 1) return null;
      const c = rgba(s.backgroundColor);
      stack.push(c);
      if (c[3] === 1) break;
    }
    return stack.reverse().reduce((b, c) => over(c, b), matchMedia('(prefers-color-scheme: dark)').matches ? [0, 0, 0, 1] : [255, 255, 255, 1]);
  };
  const seen = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement as HTMLElement & SVGGraphicsElement; // an SVG text element too
    if (!(walker.currentNode as Text).data.trim() || seen.has(el) || el.closest('style,script,title,desc,[aria-hidden="true"]')) continue;
    seen.add(el);
    const s = getComputedStyle(el), box = el.getBoundingClientRect();
    if (s.visibility !== 'visible' || box.width < 2 || box.height < 2) continue;
    const svg = el.ownerSVGElement;
    const size = parseFloat(s.fontSize) * (svg ? Math.hypot(el.getScreenCTM()!.a, el.getScreenCTM()!.b) : 1);
    if (!svg && size === 0 && rgba(s.color)[3] === 0) continue;
    if (size < 9) out.push(`text renders at ${size.toFixed(1)}px: ${name(el)}`);
    if (svg) continue;
    if (s.overflowX !== 'visible' && s.overflowX !== 'auto' && s.overflowX !== 'scroll' && el.scrollWidth > el.clientWidth + 1) out.push(`text is cut off: ${name(el)}`);
    const back = ground(el);
    if (!back) continue;
    const fore = over(rgba(s.color), back), [hi, lo] = [lum(fore), lum(back)].sort((a, b) => b - a) as [number, number], ratio = (hi + 0.05) / (lo + 0.05);
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5) - 0.01) out.push(`contrast ${ratio.toFixed(2)}:1: ${name(el)}`);
  }
  return out;
};


/** Ends the run the way a browser that can't start does: a line on stdout and exit code 3. */
const notRun = (why: string) => Console.log(`NOT_RUN layout: ${why}`).pipe(Effect.andThen(Effect.andThen(markFailed(3), Effect.fail("not-run" as const))));

/** A DevTools protocol connection. */
interface Cdp {
  readonly send: (method: string, params?: object, sessionId?: string) => Promise<any>;
  readonly events: Array<{ readonly method?: string; readonly params?: any }>;
}

/** Starts headless Chrome in a profile folder of its own and connects to it. Both are gone when the scope ends. */
const launch = Effect.fnUntraced(function* (chrome: string) {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  // Chrome's helper processes may still be writing as it ends, so the removal tries again.
  const profile = yield* Effect.acquireRelease(
    fs.makeTempDirectory({ prefix: "check-layout-" }),
    (dir) => fs.remove(dir, { recursive: true, force: true }).pipe(Effect.retry({ schedule: Schedule.spaced("100 millis"), times: 10 }), Effect.ignore),
  );
  const browser = yield* spawner.spawn(
    ChildProcess.make(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], {
      stdin: "ignore", stdout: "ignore", stderr: "pipe", forceKillAfter: "3 seconds",
    }),
  ).pipe(Effect.catch((e) => notRun(String((e.reason.cause as { readonly message?: unknown } | undefined)?.message ?? e.message))));
  const found = yield* Deferred.make<string, string>();
  let text = "";
  yield* browser.stderr.pipe(
    Stream.decodeText(),
    Stream.runForEach((chunk) => {
      text += chunk;
      const m = /DevTools listening on (ws:\S+)/.exec(text);
      return m ? Deferred.succeed(found, m[1]!) : Effect.void;
    }),
    Effect.forkScoped,
  );
  yield* browser.exitCode.pipe(Effect.andThen(() => Deferred.fail(found, `the browser exited: ${text.slice(-300)}`)), Effect.forkScoped);
  const endpoint = yield* Deferred.await(found).pipe(Effect.catch(notRun));
  return yield* Effect.acquireRelease(
    Effect.promise(async () => {
      const ws = new WebSocket(endpoint);
      await new Promise((r) => ws.addEventListener("open", r, { once: true }));
      let id = 0;
      const waiting = new Map<number, { readonly ok: (v: any) => void; readonly no: (e: Error) => void }>();
      const events: Cdp["events"] = [];
      ws.addEventListener("message", ({ data }) => {
        const m = JSON.parse(String(data));
        if (m.id) {
          const { ok, no } = waiting.get(m.id)!;
          waiting.delete(m.id);
          m.error ? no(new Error(m.error.message)) : ok(m.result);
        } else events.push(m);
      });
      const send: Cdp["send"] = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
      return { cdp: { send, events } satisfies Cdp, ws };
    }),
    ({ ws }) => Effect.sync(() => ws.close()),
  );
});

const command = Command.make(
  "check-layout.ts",
  {
    page: Argument.String("page.html").pipe(Argument.variadic(), Argument.withDescription("The page to check")),
    shots: Flag.String("shots").pipe(Flag.optional, Flag.withDescription("Write <width>-<scheme>.png here, full page")),
  },
  Effect.fnUntraced(function* ({ page: pages, shots }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const [file] = pages;
    if (pages.length !== 1 || file === undefined || !(yield* fs.exists(file))) return yield* stop(USAGE);
    const chrome = yield* findBrowser();
    if (!chrome) {
      yield* Console.log("NOT_RUN layout: no Chromium or Chrome; set CHROME_PATH");
      return yield* markFailed(3);
    }
    const kitFile = path.join(path.dirname(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url)))), "components.html");
    const kit = (yield* fs.exists(kitFile)) ? kitClasses(yield* fs.readFileString(kitFile)) : [];
    const url = (yield* path.toFileUrl(path.resolve(file))).href;
    const shotsDir = shots._tag === "Some" ? shots.value : undefined;

    const problems = new Map<string, Array<string>>(); // problem -> the views it shows in
    const result = yield* Effect.scoped(Effect.gen(function* () {
      const { cdp } = yield* launch(chrome);
      const { send, events } = cdp;
      const tab = Effect.fnUntraced(function* (sessionId: string, method: string, params?: object) {
        return yield* Effect.tryPromise({ try: () => send(method, params, sessionId), catch: (e) => e as Error });
      });
      const { targetId } = yield* Effect.tryPromise({ try: () => send("Target.createTarget", { url: "about:blank" }), catch: (e) => e as Error });
      const { sessionId } = yield* Effect.tryPromise({ try: () => send("Target.attachToTarget", { targetId, flatten: true }), catch: (e) => e as Error });
      yield* tab(sessionId, "Page.enable");
      yield* tab(sessionId, "Runtime.enable");
      if (shotsDir) yield* fs.makeDirectory(shotsDir, { recursive: true });
      for (const scheme of ["dark", "light"]) for (const width of [320, 390, 728]) {
        events.length = 0;
        yield* tab(sessionId, "Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
        yield* tab(sessionId, "Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
        yield* tab(sessionId, "Page.navigate", { url });
        for (let n = 0; n < 200 && !events.some((e) => e.method === "Page.loadEventFired"); n++) yield* Effect.sleep("50 millis");
        const settle = `document.fonts.ready.then(() => { for (const a of document.getAnimations()) { try { a.finish() } catch { a.cancel() } } return (${measure})(${JSON.stringify(kit)}) })`;
        const { result, exceptionDetails } = yield* tab(sessionId, "Runtime.evaluate", { expression: settle, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) return yield* Effect.fail(new Error(exceptionDetails.exception?.description ?? exceptionDetails.text));
        const thrown = events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => `page error: ${e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text}`);
        for (const p of new Set([...(result.value as Array<string>), ...thrown])) problems.set(p, [...(problems.get(p) ?? []), `${width} ${scheme}`]);
        if (shotsDir) {
          const { data } = yield* tab(sessionId, "Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
          yield* fs.writeFile(path.join(shotsDir, `${width}-${scheme}.png`), Buffer.from(data, "base64"));
        }
      }
    })).pipe(Effect.catch((e) => (e === "not-run" ? Effect.fail(e) : Console.log(`FAIL layout: ${(e as Error).message}`).pipe(Effect.andThen(markFailed(1)), Effect.as("failed" as const)))));
    if (result === "failed") return;
    for (const p of [...problems.keys()].filter((p) => p.startsWith("note: "))) {
      yield* Console.log(p);
      problems.delete(p);
    }
    if (problems.size) {
      yield* Console.log("FAIL layout");
      for (const [p, at] of problems) yield* Console.log(`  ${p} (${at.join(", ")})`);
      return yield* markFailed(1);
    }
    yield* Console.log("ok  layout: 320, 390 and 728 px, light and dark");
  }),
).pipe(Command.withDescription("Open a page in headless Chromium and check what the static lint can't see"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }).pipe(Effect.catch((e) => (e === "not-run" ? Effect.void : Effect.fail(e)))), () => USAGE);
