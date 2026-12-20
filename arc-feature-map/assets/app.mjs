// app: drives the real app one step at a time, the way a user would, and shows what came of it.
// Copied from arc-feature-map/assets/app.mjs. What is particular to this app is in app.config.mjs.
// Node 20 or later. The browser commands need playwright-core, which `app setup` puts in .verify/tools.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `app: drive the real app

  setup                               put the browser driver in .verify/tools (browser apps only)
  setup --explore                     and playwright-cli, for app explore
  start [SWITCH=value ...]            start an instance from empty state and check it
      --headed          show the browser window, half a second before each action (or APP_HEADED=1)
      --slow <ms>       wait this long before each action (or APP_SLOW)
      --trace           keep a Playwright trace, written by app stop (or APP_TRACE=1)
  start <process>                     start one stopped process of the running instance again
  doctor                              read-only: is the instance ours, up, and this app?
  stop [<process>]                    stop the instance, or one process of it
  status                              the instance's URL, processes and folders

Browser (found by role and accessible name, never by position)
  open [path]                         open a page of the app
  reload
  aria-click  --accessible-name <n> [--role <r>]
  aria-fill   --accessible-name <n> --text <t> [--becomes <v>]   selects what is there, types over it, and fails
                                      unless the field then holds the text (or <v>, when the app reformats it)
  aria-press  --key <k> [--accessible-name <n>]     presses on the named control, else on the focused one
  aria-select --accessible-name <n> --option <o>
  aria-hover  --accessible-name <n>
  aria-drag   --accessible-name <n> --from <x,y> --to <x,y>    real pointer; 0,0 is its top left and 1,1 its bottom right
  aria-wheel  --accessible-name <n> --by <pixels>
      --within-role <r> --within-name <n>   look only inside that part of the page (any command that finds a control)
      --within-text <t>                     look only in the smallest part that shows this text: one card of many alike
      --css <selector>                      hover, drag, wheel and click only: a canvas that has no name
  snapshot [file]                     the page as roles, names and text
  screenshot [file]                   to APP_OUT, else .verify/out, so that the app's own files do not change
  expect [--title <t>] [--url <path>]
  expect --shows <t>                  the page's visible text includes this, however it is split over elements
  expect --text <t> [--count <n>]
  expect --role <r> [--accessible-name <n>] [--has-text <t>] [--count <n>] [--texts <json array>]
         [--state <s>] [--value <v>]        enabled disabled checked unchecked pressed unpressed selected
                                            unselected expanded collapsed focused hidden
      --timeout <ms>                        wait up to this long to become true (10000)
      --stays <ms>                          must be true for all of this time, to show that nothing happens
  storage --key <k> [--includes <t>] [--absent]     the page's localStorage, to look only
  errors [--allow <t>]...             fails if any page had an uncaught error, a console error, or a request that
                                      failed or was answered 400 or more. A line that includes <t> is expected, and
                                      must have happened
  explore [command ...]               a playwright-cli command on this instance's first page, to look into something.
                                      Never proof: not inside a driven path
  trace <command> ...                 read a trace: open <trace.zip>, then actions, console, screenshot <n>
  --page <n>                          any browser command: use the nth page. --new on open: open another, as another person

Other surfaces
  http <METHOD> <path> [--body <text>] [--header <k: v>]... [checks]
      --port <name>   another port of app.config.mjs, in place of the app's url
      --status <n>  --includes <text>  --length <n>  --json <exact json>     a GET with checks retries until --timeout
  exec [--stdin <text>] -- <command> [args ...]     in an empty folder with its own HOME
  last [--exit <n>] [--stdout-includes <t>] [--stderr-includes <t>] [--stdout-is <t>] [--stdout-excludes <t>]
  file <path> [--includes <t>] [--absent]           a file in the exec folder

Exit codes: 0 it happened or it is so; 1 the app did not do it or it is not so; 2 the command is wrong;
3 the instance is missing or sick. Commands share one session: APP_SESSION names it (default "default").
`;
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const scripts = dirname(realpathSync(fileURLToPath(import.meta.url)));
const gitRoot = () => { try { return execFileSync('git', ['-C', scripts, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return fail(3, 'not in a git repository: set APP_ROOT'); } };
const root = realpathSync(process.env.APP_ROOT ?? gitRoot());
const { default: config } = await import(join(scripts, 'app.config.mjs'));
const verify = join(root, '.verify');
const session = process.env.APP_SESSION ?? 'default';
const dir = join(verify, 'sessions', createHash('sha256').update(session).digest('hex').slice(0, 12));
const stateFile = join(dir, 'state.json');
const out = process.env.APP_OUT ? resolve(process.env.APP_OUT) : join(verify, 'out');
const load = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : null);
// The page watcher reads the state as it starts, while the command that launched it writes it. A rename
// replaces the file at once; writing in place empties it first, and the watcher would read nothing.
const save = (state) => { const part = `${stateFile}.${process.pid}`; writeFileSync(part, JSON.stringify(state, null, 2)); renameSync(part, stateFile); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, ms, test, code = 3) => { for (const end = Date.now() + ms; ;) { if (await test()) return; if (Date.now() > end) fail(code, `${what} in ${ms} ms`); await sleep(150); } };

// Arguments -------------------------------------------------------------------------------

const VALUE = new Set('accessible-name role text key option title has-text count texts state value within-role within-name timeout stays page body header status includes length json stdin exit stdout-includes stderr-includes stdout-is stdout-excludes becomes from to by css url shows within-text port slow allow'.split(' '));
const BARE = new Set(['new', 'absent', 'headed', 'trace', 'explore']);
const FIND = 'accessible-name role within-role within-name within-text timeout page';
const ALLOWED = {
  setup: 'explore', start: 'headed slow trace', doctor: '', stop: '', status: '', help: '', open: 'new page', reload: 'page',
  'aria-click': `${FIND} css`, 'aria-fill': `${FIND} text becomes`, 'aria-press': `${FIND} key`, 'aria-select': `${FIND} option`, 'aria-hover': `${FIND} css`, 'aria-drag': `${FIND} css from to`, 'aria-wheel': `${FIND} css by`,
  snapshot: 'page', screenshot: 'page', storage: 'key includes absent page timeout', errors: 'allow timeout', 'page-watcher': '', expect: 'title url shows text role accessible-name has-text count texts state value within-role within-name within-text timeout stays page',
  http: 'body header status includes length json timeout port', exec: 'stdin', last: 'exit stdout-includes stderr-includes stdout-is stdout-excludes', file: 'includes absent',
};
function parse(argv) {
  const opts = {}, args = [];
  let i = 0;
  for (; i < argv.length; i++) {
    if (argv[i] === '--') { opts.command = argv.slice(i + 1); break; }
    if (!argv[i].startsWith('--')) { args.push(argv[i]); continue; }
    const [, name, joined] = /^--([a-z-]+)(?:=(.*))?$/s.exec(argv[i]) ?? [];
    if (BARE.has(name)) { opts[name] = true; continue; }
    if (!VALUE.has(name)) fail(2, `unknown option ${argv[i]}`);
    const value = joined ?? argv[++i];
    if (value === undefined) fail(2, `--${name} needs a value`);
    if (['header', 'allow'].includes(name)) (opts[name] ??= []).push(value); else opts[name] = value;
  }
  return { opts, args };
}
const on = (name) => ['1', 'true'].includes(process.env[name] ?? '');
const need = (opts, ...names) => { for (const n of names) if (opts[n] === undefined) fail(2, `--${n} is missing`); };
const ROLES = new Set('alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img insertion link list listbox listitem log main marquee math meter menu menubar menuitem menuitemcheckbox menuitemradio navigation none note option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem'.split(' '));
const number = (opts, name, otherwise) => { if (opts[name] === undefined) return otherwise; const n = Number(opts[name]); return Number.isInteger(n) && n >= 0 ? n : fail(2, `--${name} must be a whole number`); };

// Processes -------------------------------------------------------------------------------

const ps = (pid, field) => { try { return execFileSync('ps', ['-o', `${field}=`, '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
/** The same process as the one started: a reused pid has another start time. */
const alive = (p) => p && p.started !== '' && ps(p.pid, 'lstart') === p.started && !ps(p.pid, 'stat').startsWith('Z');
const holders = (port) => {
  for (const [cmd, params, re] of [['ss', ['-ltnpH', `sport = :${port}`], /pid=(\d+)/g], ['lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp'], /^p(\d+)/gm]]) {
    const r = spawnSync(cmd, params, { encoding: 'utf8' });
    if (!r.error) return [...r.stdout.matchAll(re)].map((m) => Number(m[1]));
  }
  return fail(3, 'neither ss nor lsof is installed, so it cannot be shown who holds a port');
};
const ours = (p) => holders(p.port).some((pid) => ps(pid, 'pgid') === String(p.pid));
const freePort = () => new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
function launch(state, name, command, { env = {}, port = null, cwd = root } = {}) {
  const log = openSync(join(dir, `${name}.log`), 'a');
  const child = spawn(command[0], command.slice(1), { cwd, detached: true, stdio: ['ignore', log, log], env: { ...process.env, ...env } });
  child.on('error', () => {});
  if (!child.pid) fail(3, `${name} did not start: ${command.join(' ')}`);
  child.unref();
  state.processes[name] = { pid: child.pid, started: ps(child.pid, 'lstart'), port };
  save(state);
}
async function end(state, name, seconds = 5) {
  const p = state.processes[name];
  if (alive(p)) {
    const signal = (s) => { try { process.kill(-p.pid, s); } catch { /* it went first */ } };
    signal('SIGTERM');
    for (let i = 0; i < seconds * 10 && (alive(p) || (p.port && ours(p))); i++) await sleep(100);
    if (alive(p) || (p.port && ours(p))) { signal('SIGKILL'); await sleep(300); }
  }
  delete state.processes[name];
  save(state);
}
const context = (state) => ({ root, dir, port: state.ports, switches: state.switches, url: state.url, home: join(dir, 'home') });
const specs = async (state) => Object.fromEntries((await config.processes?.(context(state)) ?? []).map((s) => [s.name, s]));
const answers = async (url) => { try { return (await fetch(url)).ok; } catch { return false; } };
async function startProcess(state, spec) {
  launch(state, spec.name, spec.command, spec);
  try { await until(`${spec.name} was not ready`, spec.timeout ?? 60000, async () => { if (!alive(state.processes[spec.name])) fail(3, `${spec.name} exited`); return spec.ready ? answers(spec.ready) : true; }); } catch (error) { error.message += `\n${readFileSync(join(dir, `${spec.name}.log`), 'utf8').slice(-1500)}`; throw error; }
}
async function sickness(state) {
  const problems = [];
  for (const name of Object.keys(await specs(state))) {
    const p = state.processes[name];
    if (!alive(p)) problems.push(`${name}: the process this session started is not running`);
    else if (p.port && !ours(p)) problems.push(`${name}: port ${p.port} is not held by the process this session started`);
  }
  if (problems.length === 0) problems.push(...(await config.doctor?.(context(state)) ?? []));
  return problems;
}
const running = () => load() ?? fail(3, `no instance in session "${session}": run app start`);
async function stopAll(state) {
  if (state.exploring) explorer(state, ['detach'], 'ignore');
  if (state.processes[WATCHER]) await end(state, WATCHER, 20); // it writes the trace as it ends
  findBrowser(state);
  for (const name of Object.keys(state.processes).reverse()) await end(state, name);
  for (let i = 0; ; i++) { try { rmSync(dir, { recursive: true, force: true }); return; } catch (error) { if (i > 20) throw error; await sleep(100); } }
}

// Browser ---------------------------------------------------------------------------------

const tools = join(verify, 'tools');
const PLAYWRIGHT = 'playwright-core@1.65.1';
const EXPLORER = '@playwright/cli@0.1.25';
const driver = () => createRequire(join(tools, 'package.json'))('playwright-core').chromium;
function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) { const r = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }); if (r.status === 0) return r.stdout.trim(); }
  return fail(3, 'no Chromium found: set CHROME_PATH');
}
const portFile = join(dir, 'profile', 'DevToolsActivePort');
const endpointOf = (state) => config.cdp?.(context(state)) ?? `http://127.0.0.1:${readFileSync(portFile, 'utf8').split('\n')[0]}`; // cdp: an app that is itself a Chromium (Electron)
/** A window that is covered, or on a screen that sleeps, must still be drawn, or a screenshot waits for ever. Wayland does not draw one; X does. */
const HEADED = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', ...(process.platform === 'linux' && process.env.DISPLAY ? ['--ozone-platform=x11'] : [])];
/** A command stopped between starting the browser and saving its pid leaves one the state does not know. A second one on its profile would hand over to it and exit, so it is found by the profile, which only this session uses. */
function findBrowser(state) {
  if (config.cdp || alive(state.processes.browser)) return;
  const flag = `--user-data-dir=${join(dir, 'profile')} `;
  for (const line of execFileSync('ps', ['-axww', '-o', 'pid=,pgid=,command='], { encoding: 'utf8', maxBuffer: 2 ** 26 }).split('\n')) {
    const [, pid, pgid, command] = /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(line) ?? [];
    if (pid === undefined || pid !== pgid || !`${command} `.includes(flag)) continue; // its helpers are in its group, and do not lead it
    state.processes.browser = { pid: Number(pid), started: ps(pid, 'lstart'), port: null };
    save(state);
    return;
  }
}
async function browser(state) {
  if (!existsSync(join(tools, 'node_modules', 'playwright-core'))) fail(3, 'the browser driver is not installed: run app setup');
  findBrowser(state);
  if (!config.cdp && !alive(state.processes.browser)) {
    if (state.headed && process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) fail(3, 'there is no display to show a browser on: leave out --headed, or run under xvfb-run');
    rmSync(portFile, { force: true });
    const sandbox = process.getuid?.() === 0 || process.env.CI ? ['--no-sandbox'] : [];
    launch(state, 'browser', [chromePath(), ...(state.headed ? HEADED : ['--headless=new', '--hide-scrollbars']), '--remote-debugging-port=0', `--user-data-dir=${join(dir, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--disable-infobars', '--window-size=1280,800', ...(config.network ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']), ...sandbox, ...(config.chromeArgs ?? []), 'about:blank']);
  }
  // Also when an earlier command launched it and was stopped before it was ready: a first start on a new machine can take over 10 s.
  if (!config.cdp) await until('the browser did not start', 30000, () => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'));
  if (!alive(state.processes[WATCHER])) launch(state, WATCHER, [process.execPath, fileURLToPath(import.meta.url), WATCHER], { env: { APP_SESSION: session, APP_ROOT: root, APP_OUT: out } });
  return driver().connectOverCDP(endpointOf(state));
}
/** Pages are numbered in the order they were opened. Each --new page is a separate person: no shared cookies or storage. */
async function withPage(state, opts, use) {
  const b = await browser(state); // never closed: the process exit disconnects, and close() would drop the other people's contexts
  if (config.cdp && state.pages.length === 0) { for (const p of b.contexts()[0]?.pages() ?? []) state.pages.push(await targetOf(p)); save(state); } // its windows are open already
  const n = number(opts, 'page', 1);
  return use(await pageOf(b, state.pages[n - 1]), b, n);
}

// Between two commands no command is connected, so a process of its own watches every page: what went
// wrong in it, and the trace. It only looks. It never runs anything in a page.
const WATCHER = 'page-watcher';
const watchFile = join(dir, 'watch.jsonl'), doneFile = join(dir, 'commands.jsonl');
const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
async function watched(state, target) { // it loads Playwright and connects first, which a slow machine can take seconds over
  try { await until('the page watcher did not see the page', 30000, () => lines(watchFile).some((l) => l.kind === 'page' && l.target === target)); } catch (error) {
    const log = join(dir, `${WATCHER}.log`);
    error.message += `; it is ${alive(state.processes[WATCHER]) ? 'running' : 'not running'}${existsSync(log) ? `, and its log ends:\n${readFileSync(log, 'utf8').slice(-1500)}` : ''}`;
    throw error;
  }
}
async function watch() {
  const state = running();
  const say = (kind, more = {}) => { if (existsSync(dir)) appendFileSync(watchFile, `${JSON.stringify({ kind, at: Date.now(), ...more })}\n`); };
  say('start');
  const endpoint = endpointOf(state), taken = new Set();
  const outside = (url) => !config.network && /^https?:/.test(url) && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname);
  async function take(page) {
    const target = await targetOf(page).catch(() => null);
    if (target === null || taken.has(target)) return;
    taken.add(target);
    const bad = (text) => say('bad', { target, text: text.slice(0, 600) });
    const where = (r) => { const u = new URL(r.url()); return `${r.method()} ${u.origin === (state.url && new URL(state.url).origin) ? u.href.slice(u.origin.length) : u.href}`; };
    page.on('pageerror', (e) => bad(`uncaught: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) bad(`console.error: ${m.text()}`); }); // a failed load is told by its request
    page.on('response', (r) => { if (r.status() >= 400) bad(`${where(r.request())} -> ${r.status()}`); });
    page.on('requestfailed', (r) => { const why = r.failure()?.errorText ?? 'failed'; if (why !== 'net::ERR_ABORTED' && !outside(r.url())) bad(`${where(r)} -> ${why}`); });
    page.on('crash', () => bad('the page crashed'));
    page.on('dialog', (d) => { say('dialog', { target, text: `${d.type()} "${d.message()}"` }); setTimeout(() => d.dismiss().catch(() => {}), 1000); }); // a command that is connected dismisses it first
    say('page', { target });
  }
  const b = await driver().connectOverCDP(endpoint);
  const [c] = b.contexts(); // pages opened later arrive here too, also those of another person
  c.on('page', take);
  for (const p of c.pages()) await take(p); // before the trace starts, so that a command waiting for its page is not kept waiting
  if (state.trace) await c.tracing.start({ screenshots: true, snapshots: false });
  let told = 0, open = false;
  const finish = async (code) => {
    if (open) await c.tracing.groupEnd().catch(() => {});
    mkdirSync(out, { recursive: true });
    if (state.trace) await c.tracing.stop({ path: join(out, 'trace.zip') }).catch(() => {});
    process.exit(code);
  };
  process.on('SIGTERM', () => finish(0));
  b.on('disconnected', () => { say('gone'); finish(0); });
  for (;; await sleep(50)) for (const l of lines(doneFile).slice(told)) { // the commands, as groups in the trace
    told++;
    await (l.kind === 'begin' ? c.tracing.group(l.text) : c.tracing.groupEnd()).catch(() => {});
    open = l.kind === 'begin';
  }
}
/** Runs playwright-cli against this instance, with its files outside the app. */
function explorer(state, argv, stdio = 'inherit') {
  const cwd = join(verify, 'out', 'explore');
  mkdirSync(cwd, { recursive: true });
  return spawnSync(process.execPath, [join(tools, 'explore', 'node_modules', '@playwright', 'cli', 'playwright-cli.js'), `-s=${basename(dir)}`, ...argv], { cwd, stdio, timeout: 120000 });
}

const targetOf = async (p) => { const cdp = await p.context().newCDPSession(p); const { targetInfo } = await cdp.send('Target.getTargetInfo'); await cdp.detach(); return targetInfo.targetId; };
async function pageOf(b, id) {
  if (id) for (const c of b.contexts()) for (const p of c.pages()) if (await targetOf(p) === id) return p;
  return undefined;
}
const opened = (page, n) => page ?? fail(2, `page ${n} is not open: run app open`);
const ANY = ['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'slider', 'spinbutton'];
const scope = (page, opts) => (opts['within-role'] ? page.getByRole(opts['within-role'], opts['within-name'] === undefined ? {} : { name: opts['within-name'], exact: true }) : page);
const exactly = (text) => new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
const pageFor = (base) => (typeof base.page === 'function' ? base.page() : base);
/** The smallest part of the page that shows the text and holds a match. */
const near = (base, text, find) => find(base.locator('*').filter({ has: pageFor(base).getByText(text, { exact: true }) }).filter({ has: find(pageFor(base)) }).last());
function control(page, opts) {
  const name = { name: opts['accessible-name'], exact: true };
  if (opts.css !== undefined) return page.locator(opts.css);
  need(opts, 'accessible-name');
  const find = (base) => (opts.role ? base.getByRole(opts.role, name) : ANY.slice(1).reduce((l, r) => l.or(base.getByRole(r, name)), base.getByRole(ANY[0], name)).or(base.locator('summary').filter({ hasText: exactly(opts['accessible-name']) })));
  const base = scope(page, opts);
  return opts['within-text'] === undefined ? find(base) : near(base, opts['within-text'], find);
}
async function act(opts, what, use, page) {
  const slow = load()?.slow ?? 0;
  if (slow > 0) await sleep(slow);
  const timeout = number(opts, 'timeout', 10000);
  const named = opts['accessible-name'];
  try { await use({ timeout }); } catch (error) {
    if (Number.isInteger(error.code)) throw error;
    if (/Unknown key|not a valid selector|Unexpected token|Malformed value|is not a <select>|Element is not an <input>/i.test(error.message)) fail(2, `${what}: ${error.message.split('\n')[0]}`);
    const found = page && named !== undefined ? await control(page, opts).count() : 1;
    if (found === 0) {
      const there = (await page.locator('body').ariaSnapshot()).split('\n').map((l) => l.replace(/^[\s-]+/, '').replace(/:$/, '')).filter((l) => ANY.includes(l.split(/[\s:]/)[0]));
      fail(1, `${what}: nothing is called "${named}"${opts.role ? ` with the role ${opts.role}` : ''}. The page has: ${there.slice(0, 40).join('; ') || 'no controls'}`);
    }
    if (found > 1) fail(1, `${what}: ${found} controls are called "${named}". Add --role, --within-role and --within-name, or --within-text`);
    fail(1, `${what}: ${error.message.split('\n').filter((l) => l.trim()).slice(0, 6).join(' | ')}`);
  }
}
async function capture(page, name) {
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, `${name}.png`) });
  writeFileSync(join(out, `${name}.aria.txt`), await ariaText(page));
}
const ariaText = async (page) => `${page.url()}\ntitle: ${await page.title()}\n${await page.locator('body').ariaSnapshot()}\n`;

const ATTRIBUTE = { pressed: ['aria-pressed', true], unpressed: ['aria-pressed', false], selected: ['aria-selected', true], unselected: ['aria-selected', false], expanded: ['aria-expanded', true], collapsed: ['aria-expanded', false] };
const STATES = ['enabled', 'disabled', 'checked', 'unchecked', 'focused', 'hidden', ...Object.keys(ATTRIBUTE)];
async function observed(page, opts) {
  if (opts.title !== undefined) { const t = await page.title(); if (t !== opts.title) return `the title is "${t}", not "${opts.title}"`; }
  if (opts.url !== undefined) { const u = new URL(page.url()), at = u.href.slice(u.origin.length); if (at !== opts.url) return `the address is ${at}, not ${opts.url}`; }
  if (opts.shows !== undefined) { const flat = (t) => t.replace(/\s+/g, ' '); if (!flat(await page.locator('body').innerText()).includes(flat(opts.shows))) return 'the page does not show it'; }
  if (opts.role === undefined && opts.text === undefined) return null;
  const find = (base) => (opts.role !== undefined
    ? base.getByRole(opts.role, opts['accessible-name'] === undefined ? {} : { name: opts['accessible-name'], exact: true })
    : base.getByText(opts.text, { exact: true }));
  const base = scope(page, opts);
  let found = opts['within-text'] === undefined ? find(base) : near(base, opts['within-text'], find);
  if (opts['has-text'] !== undefined) found = found.filter({ hasText: opts['has-text'] });
  const count = await found.count();
  if (opts.count !== undefined) { if (count !== number(opts, 'count')) return `${count} found, not ${opts.count}`; }
  if (opts.texts !== undefined) {
    const want = JSON.stringify(JSON.parse(opts.texts)), got = JSON.stringify((await found.allInnerTexts()).map((t) => t.trim()));
    if (got !== want) return `the texts are ${got}, not ${want}`;
    return null;
  }
  if (opts.state === 'hidden') { for (let i = 0; i < count; i++) if (await found.nth(i).isVisible()) return 'it is visible'; return null; }
  if (opts.count === '0') return null;
  if (count === 0) return 'it is not on the page';
  if ((opts.state || opts.value !== undefined) && count !== 1) return `${count} found, so it is not clear which one is meant`;
  if (!(await found.first().isVisible())) return 'it is on the page but not visible';
  const one = found.first();
  if (opts.value !== undefined) { const v = await one.evaluate((n) => ('value' in n && n.tagName !== 'LI' && n.tagName !== 'BUTTON' ? String(n.value) : n.getAttribute('aria-valuenow') ?? (n.isContentEditable ? n.innerText : null)));
    if (v === null) fail(2, 'it has no value to read'); if (v !== opts.value) return `the value is "${v}", not "${opts.value}"`; }
  const checkedIs = async (want) => { const c = await one.evaluate((n) => ('checked' in n && n.tagName === 'INPUT' ? String(n.checked) : n.getAttribute('aria-checked'))); return c === null ? fail(2, 'it is not something that is checked: try pressed or selected') : c === String(want); };
  if (ATTRIBUTE[opts.state]) {
    const [attribute, want] = ATTRIBUTE[opts.state];
    const v = await one.evaluate((n, a) => (a === 'aria-expanded' && n.tagName === 'SUMMARY' ? String(n.parentElement.open) : a === 'aria-selected' && n.tagName === 'OPTION' ? String(n.selected) : n.getAttribute(a)), attribute);
    if (v === null) fail(2, `it has no ${attribute}`);
    return v === String(want) ? null : `it is not ${opts.state}`;
  }
  const states = { enabled: () => one.isEnabled(), disabled: () => one.isDisabled(), checked: () => checkedIs(true), unchecked: () => checkedIs(false), focused: () => one.evaluate((e) => e === document.activeElement) };
  if (opts.state && !(await states[opts.state]())) return `it is not ${opts.state}`;
  return null;
}

// Commands --------------------------------------------------------------------------------

const commands = {
  help: () => console.log(HELP),
  setup(opts) {
    mkdirSync(verify, { recursive: true });
    if (!existsSync(join(verify, '.gitignore'))) writeFileSync(join(verify, '.gitignore'), '*\n');
    const r = spawnSync('npm', ['install', '--prefix', tools, '--no-audit', '--no-fund', '--save-exact', PLAYWRIGHT], { stdio: 'inherit' });
    if (r.status !== 0) fail(3, 'the browser driver did not install');
    console.log(`${PLAYWRIGHT} in ${tools}; browser ${chromePath()}`);
    if (!opts.explore) return;
    const e = spawnSync('npm', ['install', '--prefix', join(tools, 'explore'), '--no-audit', '--no-fund', '--save-exact', EXPLORER], { stdio: 'inherit' });
    if (e.status !== 0) fail(3, 'playwright-cli did not install');
    console.log(`${EXPLORER} in ${join(tools, 'explore')}`);
  },
  async start(opts, args) {
    if (args.length === 1 && !args[0].includes('=')) {
      for (const k of ['headed', 'slow', 'trace']) if (opts[k] !== undefined) fail(2, `--${k} is for a whole instance, not one process`);
      const state = running();
      const spec = (await specs(state))[args[0]] ?? fail(2, `no process "${args[0]}": ${Object.keys(await specs(state)).join(', ')}`);
      if (alive(state.processes[spec.name])) fail(2, `${spec.name} is already running`);
      await startProcess(state, spec);
      return console.log(`started ${spec.name}`);
    }
    for (const a of args) if (!/^[A-Z0-9_]+=/.test(a)) fail(2, `a switch must read NAME=value: ${a}`);
    const old = load();
    if (old) { if (Object.values(old.processes).some(alive)) fail(2, `session "${session}" already has an instance: app stop, or set APP_SESSION`); await stopAll(old); }
    mkdirSync(join(dir, 'home'), { recursive: true });
    mkdirSync(join(dir, 'work'), { recursive: true });
    if (!existsSync(join(verify, '.gitignore'))) writeFileSync(join(verify, '.gitignore'), '*\n');
    const state = { session, ports: {}, switches: Object.fromEntries(args.map((a) => a.split(/=(.*)/s).slice(0, 2))), processes: {}, pages: [], url: null, headed: Boolean(opts.headed) || on('APP_HEADED'), trace: Boolean(opts.trace) || on('APP_TRACE') };
    state.slow = number({ slow: opts.slow ?? process.env.APP_SLOW }, 'slow', state.headed ? 500 : 0);
    for (const name of config.ports ?? []) state.ports[name] = await freePort();
    state.url = config.url?.(context(state)) ?? null;
    save(state);
    try {
      for (const spec of Object.values(await specs(state))) await startProcess(state, spec);
      await until('the instance was not healthy', 30000, async () => { state.sick = await sickness(state); return state.sick.length === 0; }).catch((error) => { fail(3, `${error.message}: ${state.sick.join('; ')}`); });
      delete state.sick; save(state);
    } catch (error) { await stopAll(state); throw error; }
    console.log(state.url ?? 'ready');
  },
  async doctor() {
    const state = running();
    const problems = await sickness(state);
    if (problems.length > 0) fail(3, problems.join('\n'));
    console.log(`healthy ${state.url ?? ''}`.trim());
  },
  async stop(opts, [name]) {
    const state = load();
    if (!state) return console.log('nothing to stop');
    if (!name) { await stopAll(state); return console.log(state.trace && state.pages.length > 0 ? `stopped; trace in ${join(out, 'trace.zip')}` : 'stopped'); }
    if (!state.processes[name]) fail(2, `no running process "${name}": ${Object.keys(state.processes).join(', ')}`);
    await end(state, name); console.log(`stopped ${name}`);
  },
  status: () => console.log(JSON.stringify({ ...running(), folder: dir }, null, 2)),
  async open(opts, [path = '/']) {
    const state = running();
    const url = new URL(path, state.url ?? fail(2, 'this app has no url in app.config.mjs')).href;
    await withPage(state, opts, async (page, b) => {
      let p = opts.new ? undefined : page;
      if (!p) {
        const existing = state.pages.length === 0 ? b.contexts()[0].pages()[0] : undefined;
        if (existing) { p = existing; state.pages.push(await targetOf(p)); }
        else {
          const cdp = await b.newBrowserCDPSession();
          const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: false });
          const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
          // A connection only knows the contexts that were there when it was made.
          await until('the page did not open', 5000, async () => (p = await pageOf(await browser(state), targetId)) !== undefined);
          state.pages.push(targetId);
        }
        save(state);
      }
      await watched(state, state.pages[opts.new ? state.pages.length - 1 : number(opts, 'page', 1) - 1]);
      await act(opts, `open ${url}`, async () => { await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); });
      if (config.ready) await act(opts, 'the page did not become usable', ({ timeout }) => p.getByRole(config.ready.role, { name: config.ready.name, exact: true }).first().waitFor({ timeout }));
      if (process.env.APP_OUT && !existsSync(join(out, 'before.png'))) await capture(p, 'before');
      const size = await p.evaluate(() => `${innerWidth}x${innerHeight}`);
      console.log(`page ${opts.new ? state.pages.length : number(opts, 'page', 1)} ${p.url()} (${state.headed ? 'headed' : 'headless'} Chromium ${b.version()}, ${size})`);
    });
  },
  reload: (opts) => withPage(running(), opts, async (page, b, n) => { await act(opts, 'reload', () => opened(page, n).reload()); console.log('reloaded'); }),
  async 'aria-click'(opts) {
    need(opts, 'accessible-name');
    await withPage(running(), opts, (page, b, n) => act(opts, 'click', (o) => control(opened(page, n), opts).click(o), page));
    console.log(`clicked "${opts['accessible-name']}"`);
  },
  async 'aria-fill'(opts) {
    need(opts, 'accessible-name', 'text');
    await withPage(running(), opts, (page, b, n) => act(opts, 'fill', async (o) => {
      const c = control(opened(page, n), opts);
      const kind = await c.evaluate((el) => (el.tagName === 'INPUT' ? el.type : ''), undefined, o);
      if (kind === 'range') fail(2, 'a slider is moved with aria-press (ArrowRight, Home, End) or aria-drag');
      if (['color', 'date', 'datetime-local', 'month', 'time', 'week'].includes(kind)) await c.fill(opts.text, o); // the browser's own picker cannot be typed in
      else { await c.press('ControlOrMeta+a', o); if (opts.text === '') await c.press('Delete', o); else await c.pressSequentially(opts.text, o); }
      const want = opts.becomes ?? opts.text;
      const read = () => c.evaluate((el) => ('value' in el ? el.value : el.innerText), undefined, o);
      for (const end = Date.now() + 1000; (await read()) !== want; await sleep(50)) if (Date.now() > end) fail(1, `the field holds "${await read()}", not "${want}"`);
    }, page));
    console.log(`typed "${opts.text}" in "${opts['accessible-name']}"`);
  },
  async 'aria-press'(opts) {
    need(opts, 'key');
    await withPage(running(), opts, (page, b, n) => act(opts, 'press', (o) => (opts['accessible-name'] === undefined ? opened(page, n).keyboard.press(opts.key) : control(opened(page, n), opts).press(opts.key, o)), page));
    console.log(`pressed ${opts.key}`);
  },
  async 'aria-hover'(opts) {
    await withPage(running(), opts, (page, b, n) => act(opts, 'hover', (o) => control(opened(page, n), opts).hover(o), page));
    console.log('hovered');
  },
  async 'aria-drag'(opts) {
    need(opts, 'from', 'to');
    const [from, to] = ['from', 'to'].map((k) => { const xy = opts[k].split(',').map(Number); return xy.length === 2 && xy.every((v) => v >= 0 && v <= 1) ? xy : fail(2, `--${k} must be two numbers from 0 to 1, like 0.5,0.5`); });
    await withPage(running(), opts, (page, b, n) => act(opts, 'drag', async (o) => {
      const c = control(opened(page, n), opts); await c.scrollIntoViewIfNeeded(o);
      const box = await c.boundingBox(o); const at = ([x, y]) => [box.x + x * box.width, box.y + y * box.height];
      await page.mouse.move(...at(from)); await page.mouse.down(); await page.mouse.move(...at(to), { steps: 20 }); await page.mouse.up();
    }, page));
    console.log(`dragged ${opts.from} to ${opts.to}`);
  },
  async 'aria-wheel'(opts) {
    if (!/^-?\d+$/.test(opts.by ?? '')) fail(2, '--by must be a whole number of pixels');
    await withPage(running(), opts, (page, b, n) => act(opts, 'wheel', async (o) => { await control(opened(page, n), opts).hover(o); await page.mouse.wheel(0, Number(opts.by)); }, page));
    console.log(`wheeled ${opts.by}`);
  },
  async storage(opts) {
    need(opts, 'key');
    await withPage(running(), opts, async (page, b, n) => {
      opened(page, n);
      const read = () => page.evaluate((k) => localStorage.getItem(k), opts.key);
      let v, why;
      for (const end = Date.now() + number(opts, 'timeout', 5000); ; await sleep(100)) {
        v = await read();
        why = opts.absent ? (v === null ? null : `${opts.key} holds ${v.slice(0, 300)}`) : v === null ? `nothing is stored under ${opts.key}` : opts.includes !== undefined && !v.includes(opts.includes) ? `${opts.key} does not include ${opts.includes}: ${v.slice(0, 300)}` : null;
        if (!why || Date.now() > end) break;
      }
      if (why) fail(1, why);
      console.log(`${opts.key}: ${v === null ? 'nothing' : v.slice(0, 2000)}`);
    });
  },
  [WATCHER]: () => watch(),
  async errors(opts) {
    const state = running();
    if (state.pages.length === 0) fail(2, 'no page was opened, so there is nothing to look at: run app open');
    let bad, missing;
    await sleep(300); // what the last action set off
    for (const end = Date.now() + number(opts, 'timeout', 3000); ; await sleep(100)) {
      const log = lines(watchFile);
      for (const [i, l] of log.entries()) if (l.kind === 'start' && i > 0 && log[i - 1].kind !== 'gone') fail(3, 'the page watcher was stopped for part of the time, so it cannot be said that nothing went wrong');
      if (!alive(state.processes[WATCHER])) fail(3, 'the page watcher is not running, so it cannot be said that nothing went wrong');
      for (const t of state.pages) if (!log.some((l) => l.kind === 'page' && l.target === t)) fail(3, 'a page is not watched, so it cannot be said that nothing went wrong');
      const name = (t) => (state.pages.includes(t) ? `page ${state.pages.indexOf(t) + 1}` : 'another page');
      bad = log.filter((l) => l.kind === 'bad').map((l) => `${name(l.target)}: ${l.text}`);
      const allowed = opts.allow ?? [];
      missing = allowed.filter((a) => !bad.some((l) => l.includes(a)));
      bad = { all: bad, left: bad.filter((l) => !allowed.some((a) => l.includes(a))) };
      if (missing.length === 0 || Date.now() > end) break;
    }
    const distinct = [...new Set(bad.left)], times = (l) => { const n = bad.left.filter((x) => x === l).length; return n > 1 ? `${l.replaceAll('\n', ' ')} (${n} times)` : l.replaceAll('\n', ' '); };
    if (distinct.length > 0) fail(1, `${distinct.length} went wrong in the page:\n${distinct.map(times).join('\n')}`);
    if (missing.length > 0) fail(1, `--allow says this happens, and it did not: ${missing.join('; ')}`);
    console.log(`nothing went wrong in ${state.pages.length} page${state.pages.length === 1 ? '' : 's'}${bad.all.length ? ` but the ${bad.all.length} allowed` : ''}`);
  },
  explore(opts, argv) {
    if (process.env.APP_OUT) fail(2, 'exploring is not proof, so a driven path cannot do it');
    if (!existsSync(join(tools, 'explore', 'node_modules', '@playwright', 'cli'))) fail(3, 'playwright-cli is not installed: run app setup --explore');
    const verb = argv.find((a) => !a.startsWith('-'));
    if (['open', 'attach', 'detach', 'close', 'close-all', 'kill-all', 'delete-data', 'install', 'install-browser'].includes(verb) || argv.some((a) => /^(-s|--session)\b/.test(a))) fail(2, 'app keeps the browser and the session: use app open and app stop');
    const state = running();
    if (state.pages.length === 0) fail(2, 'no page is open: run app open');
    if (!state.exploring) {
      const r = explorer(state, ['attach', `--cdp=${endpointOf(state)}`], argv.length ? 'ignore' : 'inherit');
      if (r.status !== 0) fail(3, 'playwright-cli could not attach: run app explore on its own to see why');
      state.exploring = true; save(state);
    }
    if (argv.length === 0) return console.log('attached. app explore --help lists its commands');
    const r = explorer(state, argv);
    if (r.status !== 0) fail(r.status === 1 ? 1 : 3, `playwright-cli exited ${r.status ?? r.signal}`);
  },
  trace(opts, argv) { // run beside the app, since it unpacks the trace where it stands
    const cli = join(tools, 'node_modules', 'playwright-core', 'cli.js'), cwd = join(verify, 'out');
    if (!existsSync(cli)) fail(3, 'the browser driver is not installed: run app setup');
    mkdirSync(cwd, { recursive: true });
    const r = spawnSync(process.execPath, [cli, 'trace', ...argv.map((a) => (a.endsWith('.zip') && existsSync(a) ? resolve(a) : a))], { cwd, stdio: 'inherit' });
    if (r.status !== 0) fail(2, 'playwright could not read the trace');
  },
  async 'aria-select'(opts) {
    need(opts, 'accessible-name', 'option');
    await withPage(running(), opts, (page, b, n) => act(opts, 'select', (o) => opened(page, n).getByLabel(opts['accessible-name'], { exact: true }).selectOption({ label: opts.option }, o)));
    console.log(`selected "${opts.option}"`);
  },
  snapshot: (opts, [file]) => withPage(running(), opts, async (page, b, n) => {
    const text = await ariaText(opened(page, n));
    if (!file) return console.log(text);
    mkdirSync(dirname(resolve(out, file)), { recursive: true }); writeFileSync(resolve(out, file), text); console.log(resolve(out, file));
  }),
  screenshot: (opts, [file = 'proof.png']) => withPage(running(), opts, async (page, b, n) => {
    mkdirSync(dirname(resolve(out, file)), { recursive: true }); await opened(page, n).screenshot({ path: resolve(out, file) }); console.log(resolve(out, file));
  }),
  async expect(opts) {
    if (['title', 'url', 'shows', 'text', 'role'].every((k) => opts[k] === undefined)) fail(2, 'expect needs --title, --url, --shows, --text or --role');
    if (opts.text !== undefined && opts.role !== undefined) fail(2, 'use --has-text with --role, not --text');
    if (opts.state && !STATES.includes(opts.state)) fail(2, `unknown state ${opts.state}`);
    if (opts.texts !== undefined) try { JSON.parse(opts.texts); } catch { fail(2, '--texts must be a JSON array'); }
    const timeout = number(opts, 'timeout', 10000), stays = number(opts, 'stays', 0);
    number(opts, 'count');
    const label = Object.entries(opts).filter(([k]) => !['timeout', 'page'].includes(k)).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ');
    await withPage(running(), opts, async (page, b, n) => {
      opened(page, n);
      const look = async () => { try { return await observed(page, opts); } catch (error) { if (Number.isInteger(error.code)) throw error; return error.message.split('\n')[0]; } };
      let why;
      for (const end = Date.now() + timeout; ; await sleep(50)) { why = await look(); if (!why || Date.now() > end) break; }
      if (why) fail(1, `expected ${label}: ${why}`);
      for (const end = Date.now() + stays; Date.now() < end; await sleep(50)) { why = await look(); if (why) fail(1, `expected ${label} to stay so: ${why}`); }
    });
    console.log(`seen ${label}`);
  },
  async http(opts, [method, path]) {
    if (!method || !path) fail(2, 'http needs a method and a path');
    const state = running();
    if (opts.port !== undefined && !state.ports[opts.port]) fail(2, `no port "${opts.port}": ${Object.keys(state.ports).join(', ')}`);
    const url = new URL(path, opts.port !== undefined ? `http://127.0.0.1:${state.ports[opts.port]}` : state.url ?? fail(2, 'this app has no url in app.config.mjs')).href;
    if (opts.json !== undefined) try { JSON.parse(opts.json); } catch { fail(2, '--json must be JSON'); }
    const headers = Object.fromEntries([...(opts.body === undefined ? [] : ['content-type: application/json']), ...(opts.header ?? [])].map((h) => h.split(/:\s*(.*)/s).slice(0, 2)));
    const checks = (status, text) => {
      if (opts.status !== undefined && status !== number(opts, 'status')) return `the status is ${status}, not ${opts.status}`;
      if (opts.includes !== undefined && !text.includes(opts.includes)) return `the body does not include ${opts.includes}`;
      if (opts.length === undefined && opts.json === undefined) return null;
      let body; try { body = JSON.parse(text); } catch { return 'the body is not JSON'; }
      if (opts.length !== undefined && (!Array.isArray(body) || body.length !== number(opts, 'length'))) return `the list has ${body?.length} items, not ${opts.length}`;
      if (opts.json !== undefined && JSON.stringify(body) !== JSON.stringify(JSON.parse(opts.json))) return `the body is not ${opts.json}`;
      return null;
    };
    const checked = ['status', 'includes', 'length', 'json'].some((k) => opts[k] !== undefined);
    const end = Date.now() + (method === 'GET' && checked ? number(opts, 'timeout', 10000) : 0);
    for (;;) {
      let line, why;
      try { const r = await fetch(url, { method, headers, body: opts.body }); const text = await r.text(); line = `${method} ${path} -> ${r.status} ${text.slice(0, 2000)}`; why = checks(r.status, text); } catch (error) { line = `${method} ${path} -> no answer`; why = error.cause?.message ?? error.message; }
      if (why && Date.now() < end) { await sleep(150); continue; }
      console.log(line);
      if (why) fail(1, why);
      return;
    }
  },
  exec(opts) {
    if (!opts.command?.length) fail(2, 'exec needs -- and a command');
    running();
    const cwd = join(dir, 'work'), home = join(dir, 'home');
    const env = { HOME: home, XDG_CONFIG_HOME: join(home, '.config'), LANG: 'C.UTF-8', TERM: 'dumb', ...(config.env?.(context(load())) ?? {}) };
    env.PATH = [...(config.path ?? []).map((p) => resolve(root, p)), process.env.PATH].join(':');
    const r = spawnSync(opts.command[0], opts.command.slice(1), { cwd, env, encoding: 'utf8', input: opts.stdin ?? '', timeout: 60000, maxBuffer: 1 << 26 });
    if (r.error) fail(r.error.code === 'ETIMEDOUT' ? 1 : 2, `the command did not run: ${r.error.message}`);
    writeFileSync(join(dir, 'last.json'), JSON.stringify({ exit: r.status, stdout: r.stdout, stderr: r.stderr }));
    console.log(`exit ${r.status ?? r.signal}\n--- stdout\n${r.stdout}--- stderr\n${r.stderr}--- files: ${readdirSync(cwd, { recursive: true }).join(', ') || 'none'}`);
  },
  last(opts) {
    running();
    const file = join(dir, 'last.json');
    if (!existsSync(file)) fail(2, 'nothing was run with app exec');
    const r = JSON.parse(readFileSync(file, 'utf8'));
    if (!['exit', 'stdout-includes', 'stderr-includes', 'stdout-is', 'stdout-excludes'].some((k) => opts[k] !== undefined)) fail(2, 'last needs something to check');
    if (opts.exit !== undefined && r.exit !== number(opts, 'exit')) fail(1, `the exit code is ${r.exit}, not ${opts.exit}`);
    if (opts['stdout-includes'] !== undefined && !r.stdout.includes(opts['stdout-includes'])) fail(1, `stdout does not include ${opts['stdout-includes']}: ${r.stdout.slice(0, 500)}`);
    if (opts['stdout-excludes'] !== undefined && r.stdout.includes(opts['stdout-excludes'])) fail(1, `stdout includes ${opts['stdout-excludes']}`);
    if (opts['stdout-is'] !== undefined && r.stdout.trim() !== opts['stdout-is']) fail(1, `stdout is ${r.stdout.slice(0, 500)}`);
    if (opts['stderr-includes'] !== undefined && !r.stderr.includes(opts['stderr-includes'])) fail(1, `stderr does not include ${opts['stderr-includes']}: ${r.stderr.slice(0, 500)}`);
    console.log(`seen ${JSON.stringify(opts)}`);
  },
  file(opts, [path]) {
    running();
    if (!path) fail(2, 'file needs a path');
    const full = resolve(dir, 'work', path);
    if (opts.absent) { if (existsSync(full)) fail(1, `${path} exists`); return console.log(`${path} does not exist`); }
    if (!existsSync(full)) fail(1, `${path} does not exist`);
    const text = readFileSync(full, 'utf8');
    if (opts.includes !== undefined && !text.includes(opts.includes)) fail(1, `${path} does not include ${opts.includes}: ${text.slice(0, 500)}`);
    console.log(`${path}:\n${text.slice(0, 2000)}`);
  },
};

const [name = 'help', ...argv] = process.argv.slice(2);
try {
  const command = Object.hasOwn(commands, name) ? commands[name] : fail(2, `no command "${name}". See app help`);
  const { opts, args } = ['explore', 'trace'].includes(name) ? { opts: {}, args: argv } : parse(argv);
  for (const k of Object.keys(opts)) if (k !== 'command' && !ALLOWED[name].split(' ').includes(k)) fail(2, `${name} does not take --${k}`);
  for (const k of ['role', 'within-role']) if (opts[k] !== undefined && !ROLES.has(opts[k])) fail(2, `"${opts[k]}" is not an ARIA role`);
  const told = existsSync(dir) && load()?.trace && /^(open|reload|aria-|expect|storage|errors|screenshot|snapshot)/.test(name);
  if (told) appendFileSync(doneFile, `${JSON.stringify({ kind: 'begin', text: ['app', name, ...argv].join(' ') })}\n`);
  try { await command(opts, args); } finally { if (told) appendFileSync(doneFile, `${JSON.stringify({ kind: 'end' })}\n`); }
  process.exit(0);
} catch (error) {
  console.error(error.code && Number.isInteger(error.code) ? error.message : error.stack);
  process.exit(Number.isInteger(error.code) ? error.code : 2);
}
