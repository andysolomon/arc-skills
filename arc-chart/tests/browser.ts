/** A headless Chromium, spoken to over the DevTools protocol. */
import { Config, Effect, FileSystem, Option, Path, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export const findBrowser = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const set = yield* Config.option(Config.String("CHROME_PATH"));
  if (Option.isSome(set)) return set.value;
  return (yield* spawner.string(ChildProcess.make("sh", ["-c", "command -v chromium chromium-browser google-chrome google-chrome-stable | head -1"]))).trim();
});

export const openTab = Effect.fn("openTab")(function* (chrome: string) {
  const [fs, spawner] = [yield* FileSystem.FileSystem, yield* ChildProcessSpawner.ChildProcessSpawner];
  const profile = yield* fs.makeTempDirectoryScoped({ prefix: "arc-chart-tab-" });
  const browser = yield* spawner.spawn(ChildProcess.make(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"]));
  const line = yield* browser.stderr.pipe(Stream.decodeText(), Stream.splitLines, Stream.filter((text) => text.startsWith("DevTools listening on ")), Stream.runHead);
  const socket = new WebSocket(Option.getOrThrow(line).slice("DevTools listening on ".length));
  yield* Effect.addFinalizer(() => Effect.sync(() => socket.close()));
  yield* Effect.promise(() => new Promise((ready) => socket.addEventListener("open", ready, { once: true })));
  const waiting = new Map<number, (message: any) => void>();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data));
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  let count = 0;
  const send = (method: string, params: object = {}, sessionId?: string) =>
    Effect.promise(async () => {
      const id = ++count;
      const answer = new Promise<any>((resolve) => waiting.set(id, resolve));
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      const { result, error } = await answer;
      if (error !== undefined) throw new Error(`${method}: ${error.message}`);
      return result;
    });
  const { targetId } = yield* send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = yield* send("Target.attachToTarget", { targetId, flatten: true });
  const tab = (method: string, params?: object) => send(method, params, sessionId);
  yield* tab("Page.enable");
  const { frameTree } = yield* tab("Page.getFrameTree");
  /** Runs an expression with every animation and transition finished. */
  const read = Effect.fnUntraced(function* (expression: string) {
    const settled = `(async () => { await new Promise(requestAnimationFrame); for (const a of document.getAnimations()) a.finish(); return (${expression}) })()`;
    const { result, exceptionDetails } = yield* tab("Runtime.evaluate", { expression: settled, awaitPromise: true, returnByValue: true });
    if (exceptionDetails !== undefined) return yield* Effect.die(new Error(exceptionDetails.exception?.description ?? exceptionDetails.text));
    return result.value;
  });
  return {
    read,
    show: Effect.fnUntraced(function* (html: string, width: number, scheme: "light" | "dark") {
      yield* tab("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
      yield* tab("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      yield* tab("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
    }),
    press: Effect.fnUntraced(function* (key: "Tab" | "ArrowRight" | " ") {
      const code = { Tab: 9, ArrowRight: 39, " ": 32 }[key];
      const event = { key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: code, ...(key === " " ? { text: " " } : {}) };
      yield* tab("Input.dispatchKeyEvent", { type: "keyDown", ...event });
      yield* tab("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    }),
    point: (x: number, y: number) => tab("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }),
    /** What a screen reader is given: each part's role and name. */
    heard: Effect.map(tab("Accessibility.getFullAXTree"), ({ nodes }): ReadonlyArray<readonly [string, string]> => nodes.filter((n: any) => !n.ignored).map((n: any) => [n.role?.value, n.name?.value ?? ""])),
    shot: Effect.map(tab("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }), ({ data }) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0))),
  };
});
