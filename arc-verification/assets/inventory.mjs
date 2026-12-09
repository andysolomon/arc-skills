#!/usr/bin/env node
// Lists which verification techniques a repo has, with the file that shows it, and whether CI runs it.
// Reads files. Runs nothing, writes nothing, uses no network. Node 20 or later, no dependencies.
//
//   inventory.mjs [repo] [--json]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const unknown = args.find((a) => a.startsWith('--') && a !== '--json');
if (unknown) { console.error(`unknown option ${unknown}`); process.exit(2); }
const root = args.find((a) => !a.startsWith('--')) ?? '.';
if (!existsSync(root)) { console.error(`no such folder: ${root}`); process.exit(2); }
let files;
try { files = execFileSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean); } catch { console.error(`${root} is not in a git repository`); process.exit(2); }
const read = (f) => { try { const full = join(root, f); return statSync(full).size < 1 << 20 ? readFileSync(full, 'utf8') : ''; } catch { return ''; } };
const isDoc = (f) => /\.(md|mdx|txt|rst|html)$/i.test(f);
const uncommented = (f, text) => (/\.(ya?ml|sh|toml|py|rb)$|(^|\/)(Makefile|justfile)$/.test(f) ? text.replace(/(^|\s)#.*$/gm, '$1') : text);

// What the repo depends on and the commands it names.
const manifests = files.filter((f) => /(^|\/)(package\.json|pyproject\.toml|requirements[\w.-]*\.txt|setup\.cfg|go\.mod|Cargo\.toml|Gemfile|pom\.xml|build\.gradle(\.kts)?|composer\.json|mix\.exs|[\w.-]+\.csproj)$/.test(f));
const scripts = new Map(); // name -> commands, over every package.json
const deps = []; // { f, text }
for (const f of manifests) {
  const text = read(f);
  if (!f.endsWith('package.json')) { deps.push({ f, text: uncommented(f, text) }); continue; }
  try {
    const p = JSON.parse(text);
    deps.push({ f, text: Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.peerDependencies }).join('\n') });
    for (const [name, cmd] of Object.entries(p.scripts ?? {})) scripts.set(name, [...(scripts.get(name) ?? []), { f, cmd }]);
  } catch { deps.push({ f, text: '' }); }
}

// What CI runs: the workflow files, and the scripts they call, and what those call.
const ciFiles = files.filter((f) => /^(\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.ya?ml|\.circleci\/config\.ya?ml|azure-pipelines\.ya?ml|Jenkinsfile|bitbucket-pipelines\.ya?ml|\.buildkite\/[^/]+\.ya?ml|\.woodpecker\.ya?ml)$/.test(f));
const inCi = [];
const calledFiles = new Set(ciFiles), calledScripts = new Set(), queue = ciFiles.map((f) => ({ f, text: uncommented(f, read(f)) }));
while (queue.length > 0) {
  const { f, text } = queue.shift();
  inCi.push({ f, text });
  for (const [, name] of text.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:-[-\w]+(?:[= ][^\s-]\S*)?\s+)*(?:run\s+)?([\w:.-]+)/g)) if (scripts.has(name) && !calledScripts.has(name)) { calledScripts.add(name); for (const s of scripts.get(name)) queue.push({ f: `${s.f} (${name})`, text: s.cmd }); }
  for (const [path] of text.matchAll(/[\w./-]+\.(?:sh|mjs|cjs|js|ts|mts|py|rb)\b|\bMakefile\b/g)) { const at = path.replace(/^\.\//, ''); if (files.includes(at) && !calledFiles.has(at)) { calledFiles.add(at); queue.push({ f: at, text: uncommented(at, read(at)) }); } }
  if (/(^|\s)make\s/m.test(text) && files.includes('Makefile') && !calledFiles.has('Makefile')) { calledFiles.add('Makefile'); queue.push({ f: 'Makefile', text: uncommented('Makefile', read('Makefile')) }); }
}

// dep: a dependency. file: a path. run: a command in a script or in CI.
const T = [
  ['Pre-production', [
    ['Unit tests', { dep: /^(vitest|jest|mocha|ava|tap|uvu|pytest|rspec|junit.*|testify)\b|\bpytest\b|\bjunit\b|stretchr\/testify|rspec/m, file: /(^|\/)(tests?|__tests__|spec)\/.*\.(m?[jt]sx?|py|rb|go|rs|java|sh)$|[._](test|spec)\.\w+$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$/, run: /\b(vitest|jest|mocha|pytest|rspec|go test|cargo test|node --test|node \S*tests?[\/.]\S+|bash \S*tests?\/\S+|bun test|mvn test|gradle test)\b/ }],
    ['Functional tests', { dep: /^(supertest|@playwright\/test|cypress|selenium.*|capybara)/m, file: /(^|\/)(functional|e2e)\//, run: /\b(playwright test|cypress run)\b/ }],
    ['Component tests', { dep: /^(@testing-library\/|@storybook\/|enzyme|testcontainers)/m, file: /\.stories\.\w+$/ }],
    ['Fuzz tests', { dep: /^(jsfuzz|@jazzer\.js\/|atheris|cargo-fuzz|libfuzzer)/m, file: /(^|\/)fuzz(_targets|ing)?\//, run: /\b(cargo fuzz|go test .*-fuzz|afl-fuzz|jazzer|atheris)\b/ }],
    ['Property based tests', { dep: /^(fast-check|@fast-check\/|jsverify|hypothesis|proptest|quickcheck)|\bhypothesis\b|proptest|quickcheck|jqwik|gopter|StreamData/m }],
    ['Formal verification', { file: /\.(tla|lean|dfy|als|thy|smt2)$|(^|\/)formal-[^/]+\/claims\//, run: /\b(cargo kani|cbmc|dafny|lean|tlc2|formal\.mjs|verus)\b/ }],
    ['Static analysis', { dep: /^(typescript|mypy|pyright|@effect\/tsgo)$|\bmypy\b|\bpyright\b/m, file: /(^|\/)(tsconfig[\w.]*\.json|\.semgrep\.ya?ml|sonar-project\.properties|clippy\.toml)$|\.semgrep\//, run: /\b(tsc|semgrep|codeql|mypy|pyright|clippy|staticcheck|govulncheck|npm audit|sonar-scanner)\b|codeql-action/ }],
    ['Mutation tests', { dep: /^(@stryker-mutator\/|mutmut|cosmic-ray|cargo-mutants|mutant)|\bmutmut\b|pitest/m, file: /(^|\/)stryker\.conf/, run: /\b(stryker|mutmut|cargo mutants|pitest)\b/ }],
    ['Coverage tests', { dep: /^(c8|nyc|@vitest\/coverage|coverage|pytest-cov|simplecov)|pytest-cov|jacoco/m, run: /--coverage\b|\b(c8|nyc|codecov|coveralls)\b|-coverprofile/ }],
    ['Benchmark tests', { dep: /^(tinybench|benchmark|mitata|criterion|pytest-benchmark)|criterion|jmh/m, file: /(^|\/)bench(es|marks?)?\/|[._]bench\.\w+$/, run: /\b(cargo bench|vitest bench|go test .*-bench)\b/ }],
    ['Contract tests', { dep: /^(@pact-foundation\/|pact|dredd|schemathesis)|pact/m, file: /(^|\/)(pacts?|contracts?)\/.*\.(json|ya?ml|[jt]s)$/ }],
    ['Lint tests', { dep: /^(eslint|oxlint|@biomejs\/biome|stylelint|ruff|flake8|rubocop)\b|\bruff\b|rubocop/m, file: /(^|\/)(\.eslintrc|eslint\.config|biome\.json|\.oxlintrc|ruff\.toml|\.golangci|\.rubocop)/, run: /\b(eslint|oxlint|biome|ruff|golangci-lint|stylelint|shellcheck|flake8)\b/ }],
    ['Acceptance tests', { dep: /^(@cucumber\/|cucumber|behave)\b|cucumber/m, file: /\.feature$|(^|\/)acceptance\// }],
    ['Regression tests', { file: /(^|\/)regressions?\/|regression[^/]*\.\w+$/ }],
    ['Smoke tests', { file: /(^|\/)smoke[^/]*\.(sh|m?[jt]s|py)$|(^|\/)smoke\//, run: /\bsmoke\b/ }],
    ['Usability tests', {}],
    ['UI/UX tests', { dep: /^(@playwright\/test|playwright|playwright-core|cypress|puppeteer|@axe-core\/|axe-core|pa11y|chromatic|storybook|webdriverio)/m, file: /(^|\/)verify-[^/]+\/features\/|(^|\/)playwright\.config/, run: /\b(playwright test|cypress run|pa11y|lhci|chromatic)\b/ }],
    ['Penetration tests', { run: /\b(zap-baseline|zaproxy|nuclei|burp)\b|zaproxy\// }],
    ['Threat modeling', { file: /threat[-_]?model/i }],
    ['Performance tests', { dep: /^(@lhci\/|lighthouse|autocannon|clinic)/m, file: /(^|\/)(perf|performance)\/|lighthouserc/, run: /\b(lhci|lighthouse|autocannon)\b/ }],
  ]],
  ['Deploy', [
    ['Integration tests', { dep: /^(testcontainers|@testcontainers\/)|testcontainers/m, file: /(^|\/)integration[-_]?(tests?)?\/|integration[._](test|spec)\.\w+$/, run: /\btest:integration\b/ }],
    ['Tap compare', { file: /tap[-_]?compare|(^|\/)diffy/i, dep: /^(scientist|laboratory)\b/m }],
    ['Load tests', { dep: /^(k6|artillery|autocannon|locust|gatling)\b|\blocust\b|gatling/m, file: /(^|\/)(k6|load[-_]?tests?|locustfile)/, run: /\b(k6 run|artillery run|locust|vegeta|wrk)\b/ }],
    ['Shadowing', { file: /shadow[-_]?(traffic|requests?|reads?)|traffic[-_]?mirror/i }],
    ['Config tests', { run: /\b(kubeconform|kubeval|helm lint|terraform validate|docker compose config|conftest|actionlint|nginx -t)\b/, file: /config[._](test|spec)\.\w+$/ }],
    ['Soak tests', { file: /(^|\/)soak/ }],
  ]],
  ['Release', [
    ['Canarying', { file: /canary/i, run: /\bcanary\b/, dep: /argo-rollouts|flagger/m }],
    ['Monitoring', { dep: /^(prom-client|prometheus[-_]client|@opentelemetry\/sdk-metrics|dd-trace|newrelic)|prometheus/m, file: /(^|\/)(prometheus|grafana|alertmanager|alerts?)[^/]*(\/|\.(ya?ml|json)$)/ }],
    ['Traffic shaping', { file: /(^|\/)(istio|envoy|virtual-?service)[^/]*\.ya?ml$|rollout[^/]*\.ya?ml$/i }],
    ['Feature flagging', { dep: /^(launchdarkly|@launchdarkly\/|unleash|@unleash\/|flags|@openfeature\/|@growthbook\/|posthog|configcat|@vercel\/flags)|launchdarkly|openfeature/m, file: /(^|\/)(feature[-_]?flags?)[^/]*\.\w+$/i }],
    ['Exception tracking', { dep: /^(@sentry\/|sentry|@bugsnag\/|rollbar|@honeybadger|@airbrake)|sentry[-_]sdk|bugsnag|rollbar/m }],
  ]],
  ['Post release', [
    ['Teeing', { file: /(^|\/)(goreplay|traffic[-_]?replay|tee[-_]?traffic)/i }],
    ['Profiling', { dep: /^(@google-cloud\/profiler|@pyroscope\/|pyroscope|@datadog\/pprof)|net\/http\/pprof/m }],
    ['Logs/events', { dep: /^(pino|winston|bunyan|loglevel|structlog|loguru|evlog)\b|structlog|uber\.org\/zap|zerolog/m, file: /(^|\/)(logger|logging)\.\w+$/ }],
    ['Chaos testing', { dep: /^(chaos|toxiproxy)/m, file: /(^|\/)chaos/i, run: /\b(litmusctl|chaosctl|toxiproxy)\b/ }],
    ['A/B tests', { dep: /^(@growthbook\/|@optimizely\/|@statsig\/|statsig)/m, file: /(^|\/)experiments?\/[^/]+\.[jt]sx?$/ }],
    ['Tracing', { dep: /^(@opentelemetry\/|dd-trace|jaeger|@effect\/opentelemetry|opentelemetry)|opentelemetry|jaeger/m }],
    ['Dynamic exploration', { dep: /^(@honeycombio\/)|honeycomb/m }],
    ['Real user monitoring', { dep: /^(web-vitals|@datadog\/browser-rum|@vercel\/speed-insights|@sentry\/(browser|react|nextjs))/m }],
    ['Auditing', { file: /audit[-_]?(log|trail|event)s?[^/]*\.\w+$/i }],
    ['Oncall experience', { file: /(^|\/)(runbooks?|on-?call)[^/]*(\/[^/]+)*\.md$/i }],
  ]],
];
const anyMatch = (list, re, label) => { for (const { f, text } of list) { const m = re.exec(text); if (m) return `${f}: ${label ?? ''}${m[0].trim().split('\n')[0]}`; } return null; };
const commands = [...scripts].flatMap(([name, list]) => list.map((s) => ({ f: `${s.f} (${name})`, text: s.cmd })));
// Build output, and skills installed for agents, which are not this repo's own checks. A formal-* or verify-* skill is.
const own = /(^|\/)(node_modules|vendor|dist|build)\/|(^|\/)\.(agents|claude|cursor|codex)\/(?!skills\/(formal|verify)-)/;
const rows = T.flatMap(([stage, list]) => list.map(([name, d]) => {
  const ci = d.run ? anyMatch(inCi, d.run) : null;
  const file = d.file ? files.find((f) => !own.test(f) && d.file.test(f) && (!isDoc(f) || /threat|runbook|on-?call|features\//i.test(f))) : undefined;
  // A test file that CI names by path runs in CI too.
  const byPath = file && d.file ? [...calledFiles].find((f) => !ciFiles.includes(f) && d.file.test(f)) : undefined;
  const evidence = ci ?? byPath ?? (d.dep ? anyMatch(deps, d.dep) : null) ?? (d.run ? anyMatch(commands, d.run) : null) ?? file;
  return { stage, technique: name, state: ci || byPath ? 'in CI' : evidence ? 'present' : 'not found', evidence: evidence ?? null };
}));
if (args.includes('--json')) console.log(JSON.stringify({ ci: ciFiles, rows }, null, 2));
else {
  console.log(`CI: ${ciFiles.join(', ') || 'no CI file found'}`);
  for (const [stage] of T) {
    console.log(`\n${stage}`);
    for (const r of rows.filter((x) => x.stage === stage)) console.log(`  ${r.state.padEnd(10)} ${r.technique.padEnd(22)} ${r.evidence ?? ''}`);
  }
  console.log(`\n${rows.filter((r) => r.state === 'in CI').length} in CI, ${rows.filter((r) => r.state === 'present').length} present but not seen in CI, ${rows.filter((r) => r.state === 'not found').length} not found.`);
  console.log('"in CI" means that CI names it, not that it can fail. "present" may be a dependency that nothing uses. "not found" means that no file this tool knows shows it: look by hand. Monitoring after release is one row with Monitoring at release.');
}
