#!/usr/bin/env node
// Build a page that renders the kit's components with realistic worst-case data:
// long unbreakable words, long paths and URLs, zero, exactly one, huge counts,
// right-to-left text, many rows. Demo data is chosen to make a design look good;
// this undoes that choice. Method after break-ui (emilkowalski/skills, MIT).
//
//   node tests/worst-case.ts <out.html>
//
// It builds its <style> from template.html plus the kit's component blocks, so it tests
// the kit as it is now. tests/test-layout.ts opens the result: nothing may push the page
// sideways or get cut off. Charts have their own worst case, in tests/test-chart.ts.
import { Console, Effect, FileSystem, Path } from "effect";
import { Argument, Command } from "effect/cli";
import { failureCode, main, skillDirectory, stop } from "../scripts/lib.ts";

const USAGE = "usage: node tests/worst-case.ts <out.html>";

const LONG_PATH = 'packages/notifications/src/preferences/Benachrichtigungseinstellungen/useNotificationPreferencesSubscription.test.ts';
const LONG_URL = 'https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved';
const EMAIL = 'bartholomew.fitzgerald@northwind-industries-holdings.example.com';

const body = `
  <div class="kicker">worst case · every kit component · not a real page</div>
  <h1>Benachrichtigungseinstellungen für Aleksandra Wiśniewska-Kowalczyk: 1,284,000 Ereignisse.</h1>
  <p class="lede">A headline and lede with an unbreakable German compound, a long hyphenated name, and a seven-digit count. ${EMAIL} sits in running text.</p>

  <section>
    <h2>stats: huge, zero, exactly one</h2>
    <div class="stats">
      <div class="stat"><b>1,284,000<small> / 1,284,001</small></b><span>events delivered to subscribers in the last thirty days across every region</span></div>
      <div class="stat"><b>0<small> / 40</small></b><span>runs</span></div>
      <div class="stat"><b>1<small> run</small></b><span>NOT_RUN on CI</span></div>
    </div>
  </section>

  <section>
    <h2>steps: long labels, long captions, a tip at the edge</h2>
    <div class="steps">
      <div class="steps-bar" role="radiogroup" aria-label="Steps">
        <label><input type="radio" name="wc-step" value="0" checked>All</label>
        <label><input type="radio" name="wc-step" value="1">1 Benachrichtigungseinstellungen</label>
        <label><input type="radio" name="wc-step" value="2">2 نور الهدى</label>
        <label><input type="radio" name="wc-step" value="3">3 J</label>
      </div>
      <div class="steps-fig"><p class="sub" data-s="1 2" data-tip="${EMAIL} opened ${LONG_URL}" tabindex="0">A figure part tagged for steps 1 and 2, with a long tip.</p><p class="sub tip-end" data-s="3" data-tip="${LONG_PATH}" tabindex="0" style="text-align:right">A part at the right edge, tagged for step 3.</p></div>
      <ol class="steps-text">
        <li data-s="1">${LONG_PATH} is read for ${EMAIL}, then every one of 1,284,000 subscribers.</li>
        <li data-s="2">نور الهدى عبد الرحمن sees the digest in the right direction.</li>
        <li data-s="3">J.</li>
      </ol>
    </div>
  </section>

  <section>
    <h2>changes: a path with no break points</h2>
    <div class="wide">
      <table class="changes stack-sm">
        <tr><th>file</th><th>+/−</th><th>what</th></tr>
        <tr><td class="f">${LONG_PATH}<span class="kind">new</span></td><td class="n">+12,840 −9,999</td><td>A generated fixture with every locale's notification strings, including the German compound above.</td></tr>
        <tr><td class="f">a.ts</td><td class="n">+0 −0</td><td>Renamed only.</td></tr>
        <tr><td class="f">IMG_20250914_183022_HDR_portrait_edited_edited.HEIC</td><td class="n">+1</td><td>Binary.</td></tr>
      </table>
    </div>
  </section>

  <section>
    <h2>findings: long location, right-to-left name</h2>
    <ul class="findings">
      <li><span class="st fail">FAIL</span><div><b>Unsubscribe link for ${EMAIL} 404s</b><p>The link drops the query string.</p><span class="at">${LONG_URL}</span></div></li>
      <li><span class="st warn">WARN</span><div><b>نور الهدى عبد الرحمن renders left-to-right in the digest</b><p>Set dir="auto" on user-supplied names.</p><span class="at">${LONG_PATH}:1284</span></div></li>
      <li><span class="st nr">NOT_RUN</span><div><b>J</b><p>One-letter title.</p></div></li>
    </ul>
  </section>

  <section>
    <h2>compare: one cell much longer than the rest</h2>
    <div class="wide">
      <table class="compare stack-sm">
        <tr><th>option</th><th>setup</th><th>cost</th><th>fits because</th></tr>
        <tr><td class="pick">Benachrichtigungseinstellungen-Dienst</td><td>one</td><td>$12,345,678.90</td><td>${LONG_URL}</td></tr>
        <tr><td>Jo</td><td>—</td><td>$0</td><td>Short.</td></tr>
      </table>
    </div>
  </section>

  <section>
    <h2>decisions: long options</h2>
    <div class="decisions">
      <details open>
        <summary>1. Should the Benachrichtigungseinstellungen migration run for all 1,284,000 subscribers at once, or region by region?</summary>
        <ul>
          <li class="pick"><span class="k">A</span><div><b>Region by region, starting with the smallest (Jo's test workspace)</b><span class="rec">RECOMMENDED</span><p>${EMAIL} gets the first report.</p></div></li>
          <li><span class="k">B</span><div><b>All at once</b><p>Faster.</p></div></li>
        </ul>
      </details>
    </div>
  </section>

  <section>
    <h2>timeline and packet: long lines</h2>
    <ol class="timeline">
      <li class="is-key"><time>2026-11-23 09:12</time>Deploy ${LONG_PATH} rolls out to every region at once.</li>
      <li><time>2026-11-23 09:20</time>1 error.</li>
    </ol>
    <dl class="packet">
      <div><dt>revision</dt><dd>unknown</dd></div>
      <div><dt>changed</dt><dd>3 files, +12,841 −9,999</dd></div>
      <div><dt>evidence</dt><dd><ul>
        <li><code>${LONG_PATH}</code> → 1,284 passed</li>
        <li><code>pnpm test</code> → 0 failed</li>
      </ul></dd></div>
      <div><dt>checks</dt><dd><ul class="checks">
        <li><span class="st fail">FAIL</span><span>${LONG_PATH}</span></li>
        <li><span class="st nr">NOT_RUN</span><span>e2e</span></li>
        <li><span class="st pass">PASS</span><span>unit</span></li>
      </ul></dd></div>
      <div><dt>open</dt><dd>${LONG_URL}</dd></div>
    </dl>
  </section>`;

/** The page: the kit's own CSS and every component with its worst data. */
export const worstCasePage = (tpl: string, kit: string): string => {
  const tplCss = tpl.slice(tpl.indexOf("<style>") + 7, tpl.indexOf("</style>"));
  const kitCss = kit.slice(kit.indexOf("/* component: "), kit.indexOf("</style>"));
  const style = `<style>\n${tplCss}\n${kitCss}</style>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kit Worst Case</title>
<meta name="color-scheme" content="dark light">
${style}
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
};

const command = Command.make(
  "worst-case.ts",
  { out: Argument.String("out.html").pipe(Argument.variadic(), Argument.withDescription("Where to write the page")) },
  Effect.fnUntraced(function* ({ out: outs }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const [out] = outs;
    if (!out) return yield* stop(USAGE);
    const skill = yield* skillDirectory;
    // A real page is the template's base plus the kit's component blocks; test exactly that.
    const page = worstCasePage(yield* fs.readFileString(path.join(skill, "template.html")), yield* fs.readFileString(path.join(skill, "components.html")));
    yield* fs.writeFileString(out, page).pipe(Effect.catchTag("PlatformError", (e) => stop(`worst-case: cannot write ${out} (${failureCode(e)})`, 1)));
    yield* Console.log(`wrote ${out}`);
  }),
).pipe(Command.withDescription("Build a page that renders the kit's components with realistic worst-case data"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }), () => USAGE);
