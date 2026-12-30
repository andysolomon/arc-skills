#!/usr/bin/env node
/**
 * Tests for scripts/lint.ts. Run: node arc-html-response/tests/test-lint.ts
 */
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSuite, needPackages, runCmd, SKILL_DIR, typecheck, withTempDir } from "./helpers.ts";

needPackages(SKILL_DIR, "page lint tests");
typecheck(SKILL_DIR);

const lint = join(SKILL_DIR, "scripts", "lint.ts");
const suite = createSuite();

withTempDir("arc-lint-", (work) => {
  const page = (name: string, headExtra: string, body: string): string => {
    const file = join(work, `${name}.html`);
    writeFileSync(
      file,
      `<!doctype html><html><head><meta charset="utf-8">\n` +
        `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
        `<title>Test Page</title><style>body{color:#fff}${headExtra}</style></head>\n` +
        `<body><main>\n${body}</main></body></html>\n`,
    );
    return file;
  };

  const expect = (wantCode: number, name: string, needle = "", scripted = false) => {
    const args = scripted ? [lint, "--scripted", join(work, `${name}.html`)] : [lint, join(work, `${name}.html`)];
    suite.check(name, wantCode, needle, process.execPath, args);
  };

  const SVG_OK =
    '<svg viewBox="0 0 10 10" role="img" aria-labelledby="dot-title dot-desc"><title id="dot-title">Dot</title><desc id="dot-desc">One dot.</desc><circle cx="5" cy="5" r="4"/></svg>';

  page("clean", "", `<p>Hello</p>${SVG_OK}`);
  expect(0, "clean", "PASS");

  page("svg-no-desc", "", '<svg viewBox="0 0 10 10" role="img"><title>Dot</title><circle cx="5" cy="5" r="4"/></svg>');
  expect(1, "svg-no-desc", "needs a <title> and a <desc>");

  page("svg-decorative", "", '<svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4"/></svg>');
  expect(0, "svg-decorative", "PASS");

  page("inline-script", "", "<script>alert(1)</script>");
  expect(1, "inline-script", "<script>");

  page("cdn-script", "", '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0"></script>');
  expect(1, "cdn-script", "<script>");

  page("handler", "", '<p onclick="x()">x</p>');
  expect(1, "handler", "on*= handler");

  page("js-url", "", '<a href="javascript:void(0)">x</a>');
  expect(1, "js-url", "javascript: URL");

  page("link-tag", "", '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">');
  expect(1, "link-tag", "<link>");

  page("font-face", "@font-face{font-family:X;src:url(https://x.test/x.woff2)}", "<p>x</p>");
  expect(1, "font-face", "@font-face");

  page("form-tag", "", "<form><input></form>");
  expect(1, "form-tag", "blocked tag");

  page("input-ok", "", '<input type="radio" id="a"><label for="a">A</label>');
  expect(0, "input-ok", "PASS");

  page("local-path", "", "<p>Saved to /home/someone/project/report.html</p>");
  expect(1, "local-path", "local path");

  page("secret-url", "", "<p>Connected via postgres://checkout_rw:tr0ub4dor@db-3.internal:5432/app</p>");
  expect(1, "secret-url", "possible secret or credential");

  page("secret-token", "", "<p>Key: sk-ant-api03-abcdefghijklmnopqrstuvwx</p>");
  expect(1, "secret-token", "possible secret or credential");

  page("secret-pem", "", "<pre>-----BEGIN RSA PRIVATE KEY-----</pre>");
  expect(1, "secret-pem", "possible secret or credential");

  page("plain-url-ok", "", '<p>Docs at <a href="https://example.com/path" target="_blank" rel="noopener noreferrer">example</a>.</p>');
  expect(0, "plain-url-ok", "(0 warning(s)");

  page("filler-prose", "", "<p>In order to utilize the cache prior to deploy, restart it.</p>");
  expect(0, "filler-prose", "WARN wordy filler");

  page("filler-in-code-ok", "", "<p>Calls <code>utilizeCache()</code> safely.</p>");
  expect(0, "filler-in-code-ok", "(0 warning(s)");

  page("local-img", "", '<img src="chart.png" alt="">');
  expect(1, "local-img", "image not from https");

  page("remote-img", "", '<img src="https://example.com/a.png" alt=""><img src="data:image/png;base64,AA" alt="">');
  expect(0, "remote-img", "PASS");

  page("unguarded-motion", "@keyframes grow{from{transform:scaleX(0)}} .b{animation:grow 1s}", "<p>x</p>");
  expect(1, "unguarded-motion", "prefers-reduced-motion");

  page("leftover-keyframes", "@keyframes rise{from{opacity:0}} .still{animation:none!important}", "<p>x</p>");
  expect(0, "leftover-keyframes", "PASS");

  page("guarded-motion", "@media (prefers-reduced-motion: no-preference){.b{animation:grow 1s backwards}} @keyframes grow{from{transform:scaleX(0)}}", "<p>x</p>");
  expect(0, "guarded-motion", "PASS");

  page("scroll-driven", "@media (prefers-reduced-motion: no-preference){section{animation:r linear both;animation-timeline:view()}} @keyframes r{from{opacity:0}}", "<p>x</p>");
  expect(1, "scroll-driven", "scroll-driven");

  page("prose-mentions-css", "", "<p>Avoid <code>animation-timeline</code> and <code>@import</code> on these pages.</p>");
  expect(0, "prose-mentions-css", "PASS");

  page("em-dash", "", "<p>One — two</p>");
  expect(0, "em-dash", "WARN em dash");

  page("transition-all", ".b{transition:all .2s}", "<p>x</p>");
  expect(0, "transition-all", "WARN transition: all");

  page("ease-in", ".b{transition:opacity .2s ease-in}", "<p>x</p>");
  expect(0, "ease-in", "WARN ease-in");

  page("ease-in-out-ok", ".b{transition:transform .3s ease-in-out}", "<p>x</p>");
  expect(0, "ease-in-out-ok", "(0 warning(s)");

  page("too-big", "", `<p>${"a".repeat(600_000)}</p>`);
  expect(1, "too-big", "size:");

  // Scripted rung (--scripted)
  const BTN = '<button type="button" id="b" hidden>Next</button>';
  page("sc-ok", "", `${BTN}<script>const b=document.getElementById('b');b.hidden=false;b.addEventListener('click',()=>{b.textContent='Done'})</script>`);
  expect(0, "sc-ok", "(0 warning(s)", true);
  expect(1, "sc-ok", "lint it with --scripted", false);

  page("sc-two", "", `${BTN}<script>1</script><script>2</script>`);
  expect(1, "sc-two", "a scripted page has one", true);

  page("sc-src", "", `${BTN}<script src="https://cdn.jsdelivr.net/npm/x@1.0.0"></script>`);
  expect(1, "sc-src", "<script src>", true);

  page("sc-module", "", `${BTN}<script type="module">1</script>`);
  expect(1, "sc-module", "with attributes", true);

  page("sc-fetch", "", `${BTN}<script>\nfetch('/api/votes')\n</script>`);
  expect(1, "sc-fetch", "network call", true);

  page("sc-socket", "", `${BTN}<script>new WebSocket('wss://x.test')</script>`);
  expect(1, "sc-socket", "network call", true);

  page("sc-storage", "", `${BTN}<script>localStorage.setItem('k','v')</script>`);
  expect(1, "sc-storage", "keeps nothing", true);

  page("sc-eval", "", `${BTN}<script>eval('1')</script>`);
  expect(1, "sc-eval", "from a string", true);

  page("sc-innerhtml", "", `${BTN}<script>document.body.innerHTML='<p>x</p>'</script>`);
  expect(1, "sc-innerhtml", "from a string", true);

  page("sc-parent", "", `${BTN}<script>window.parent.postMessage('x','*')</script>`);
  expect(1, "sc-parent", "outside its frame", true);

  page("sc-animate", "", `${BTN}<script>document.body.animate([{opacity:0}],200)</script>`);
  expect(1, "sc-animate", "motion stays CSS", true);

  page("sc-handler", "", '<button onclick="go()">Go</button><script>function go(){}</script>');
  expect(1, "sc-handler", "on*= handler", true);

  page("sc-no-hidden", "", '<button type="button" id="b">Next</button><script>1</script>');
  expect(0, "sc-no-hidden", "WARN nothing starts hidden", true);

  page("sc-prose", "", `${BTN}<p>The page never calls fetch( or localStorage.</p><script>1</script>`);
  expect(0, "sc-prose", "(0 warning(s)", true);

  // Bar charts, links, dates and leftovers
  page("bars-unnamed", "", '<div class="bars"><div class="bar">a</div></div>');
  expect(1, "bars-unnamed", "bar chart at line");
  page("bars-named", "", '<div class="bars" role="img" aria-label="a is 3 times b"><div class="bar">a</div></div>');
  expect(0, "bars-named", "(0 warning(s)");

  page("link-bare", "", '<p><a href="https://example.com">x</a></p>');
  expect(1, "link-bare", "external link without");
  page("link-safe", "", '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">x</a></p>');
  expect(0, "link-safe", "(0 warning(s)");
  page("date-relative", "", "<p>It broke 3 days ago.</p>");
  expect(0, "date-relative", "WARN relative date");

  copyFileSync(join(SKILL_DIR, "template.html"), join(work, "untouched.html"));
  expect(0, "untouched", "placeholder title");

  const worst = join(work, "worst.html");
  const buildWorst = runCmd(process.execPath, [join(SKILL_DIR, "tests", "worst-case.ts"), worst]);
  if (buildWorst.code === 0) {
    suite.check("worst-case page passes lint", 0, "PASS", process.execPath, [lint, worst]);
  } else {
    suite.no("worst-case page passes lint", buildWorst.out);
  }

  for (const name of ["template", "components", "scripted"] as const) {
    const args = name === "scripted" ? [lint, "--scripted", join(SKILL_DIR, `${name}.html`)] : [lint, join(SKILL_DIR, `${name}.html`)];
    suite.check(`${name}.html passes lint`, 0, "PASS", process.execPath, args);
  }
});

suite.finish();
