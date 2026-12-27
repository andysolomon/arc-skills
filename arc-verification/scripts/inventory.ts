#!/usr/bin/env node
/**
 * Lists which verification techniques a repo has, with the file that shows it, and whether CI runs it.
 * Reads files. Runs nothing from the repo, writes nothing, uses no network. Node 24.2 or newer.
 *
 *   node inventory.ts [repo] [--json]
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Option, Path, Runtime, Schema, Stream } from "effect";
import { Argument, CliError, CliOutput, Command, Flag } from "effect/cli";
import { ChildProcess } from "effect/process";

/** Ends the command with a message for its user and an exit code. */
class Stop extends Schema.TaggedError<Stop>()("Stop", { message: Schema.String, code: Schema.Int }) {
  override readonly [Runtime.errorExitCode] = this.code;
  override readonly [Runtime.errorReported] = false;
}
const stop = (message: string): Effect.Effect<never, Stop> => Effect.fail(new Stop({ message, code: 2 }));

/** A file of the repo and what it says. */
interface Source { readonly f: string; readonly text: string }
interface Script { readonly f: string; readonly cmd: string }
/** What shows a technique: a dependency, a path, or a command in a script or in CI. */
interface Detector { readonly dep?: RegExp; readonly file?: RegExp; readonly run?: RegExp }
interface Row { readonly stage: string; readonly technique: string; readonly state: "in CI" | "present" | "not found"; readonly evidence: string | null }

const isDoc = (f: string) => /\.(md|mdx|txt|rst|html)$/i.test(f);
const uncommented = (f: string, text: string) => (/\.(ya?ml|sh|toml|py|rb)$|(^|\/)(Makefile|justfile)$/.test(f) ? text.replace(/(^|\s)#.*$/gm, "$1") : text);

/** The parts of a package.json that this tool reads. What is not an object counts as empty. */
const Bag = Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.catchDecoding(() => Effect.succeedSome({})));
const Manifest = Schema.Struct({
  dependencies: Schema.optionalKey(Bag), devDependencies: Schema.optionalKey(Bag), peerDependencies: Schema.optionalKey(Bag), scripts: Schema.optionalKey(Bag),
});
const readManifest = Schema.decodeUnknownOption(Schema.fromJsonString(Manifest));

const MANIFEST = /(^|\/)(package\.json|pyproject\.toml|requirements[\w.-]*\.txt|setup\.cfg|go\.mod|Cargo\.toml|Gemfile|pom\.xml|build\.gradle(\.kts)?|composer\.json|mix\.exs|[\w.-]+\.csproj)$/;
const CI_FILE = /^(\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.ya?ml|\.circleci\/config\.ya?ml|azure-pipelines\.ya?ml|Jenkinsfile|bitbucket-pipelines\.ya?ml|\.buildkite\/[^/]+\.ya?ml|\.woodpecker\.ya?ml)$/;

const TECHNIQUES: ReadonlyArray<readonly [stage: string, list: ReadonlyArray<readonly [name: string, how: Detector]>]> = [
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
/** Build output, and skills installed for agents, which are not this repo's own checks. A formal-* or verify-* skill is. */
const OWN = /(^|\/)(node_modules|vendor|dist|build)\/|(^|\/)\.(agents|claude|cursor|codex)\/(?!skills\/(formal|verify)-)/;

/** The files that git lists, tracked or not ignored, or null when the folder is not in a repository. */
const listFiles = Effect.fnUntraced(
  function* (root: string) {
    const child = yield* ChildProcess.make("git", ["-C", root, "ls-files", "-co", "--exclude-standard", "-z"], { stdin: "ignore" });
    const [out, , code] = yield* Effect.all(
      [Stream.mkString(Stream.decodeText(child.stdout)), Stream.runDrain(child.stderr), child.exitCode],
      { concurrency: 3 },
    );
    return Number(code) === 0 ? out.split("\0").filter(Boolean) : null;
  },
  Effect.scoped,
  Effect.catchTag("PlatformError", () => Effect.succeed(null)),
);

/** The text of a file of the repo. Empty when it is unreadable or 1 MiB or more. */
const makeReader = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  return (f: string) =>
    Effect.gen(function* () {
      const full = path.join(root, f);
      if (Number((yield* fs.stat(full)).size) >= 1 << 20) return "";
      return decoder.decode(yield* fs.readFile(full));
    }).pipe(Effect.orElseSucceed(() => ""));
});
type Reader = (f: string) => Effect.Effect<string>;

/** What the repo depends on and the commands it names, from its manifests. */
const readManifests = Effect.fnUntraced(function* (files: ReadonlyArray<string>, read: Reader) {
  const scripts = new Map<string, ReadonlyArray<Script>>(); // name -> commands, over every package.json
  const deps: Array<Source> = [];
  for (const f of files.filter((x) => MANIFEST.test(x))) {
    const text = yield* read(f);
    if (!f.endsWith("package.json")) { deps.push({ f, text: uncommented(f, text) }); continue; }
    const manifest = readManifest(text);
    if (Option.isNone(manifest)) { deps.push({ f, text: "" }); continue; }
    const { dependencies, devDependencies, peerDependencies, scripts: named } = manifest.value;
    deps.push({ f, text: Object.keys({ ...dependencies, ...devDependencies, ...peerDependencies }).join("\n") });
    for (const [name, cmd] of Object.entries(named ?? {})) if (typeof cmd === "string") scripts.set(name, [...(scripts.get(name) ?? []), { f, cmd }]);
  }
  return { scripts, deps };
});

/** What CI runs: the workflow files, and the scripts they call, and what those call. */
const readCi = Effect.fnUntraced(function* (files: ReadonlyArray<string>, scripts: ReadonlyMap<string, ReadonlyArray<Script>>, read: Reader) {
  const known = new Set(files);
  const ciFiles = files.filter((f) => CI_FILE.test(f));
  const inCi: Array<Source> = [];
  const calledFiles = new Set(ciFiles), calledScripts = new Set<string>();
  const queue: Array<Source> = [];
  for (const f of ciFiles) queue.push({ f, text: uncommented(f, yield* read(f)) });
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const { text } = next;
    inCi.push(next);
    for (const [, name] of text.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:-[-\w]+(?:[= ][^\s-]\S*)?\s+)*(?:run\s+)?([\w:.-]+)/g)) {
      const named = name === undefined ? undefined : scripts.get(name);
      if (name !== undefined && named !== undefined && !calledScripts.has(name)) {
        calledScripts.add(name);
        for (const s of named) queue.push({ f: `${s.f} (${name})`, text: s.cmd });
      }
    }
    for (const [path] of text.matchAll(/[\w./-]+\.(?:sh|mjs|cjs|js|ts|mts|py|rb)\b|\bMakefile\b/g)) {
      const at = path.replace(/^\.\//, "");
      if (known.has(at) && !calledFiles.has(at)) { calledFiles.add(at); queue.push({ f: at, text: uncommented(at, yield* read(at)) }); }
    }
    if (/(^|\s)make\s/m.test(text) && known.has("Makefile") && !calledFiles.has("Makefile")) {
      calledFiles.add("Makefile");
      queue.push({ f: "Makefile", text: uncommented("Makefile", yield* read("Makefile")) });
    }
  }
  return { ciFiles, calledFiles, inCi };
});

/** The first source whose text matches, as `file: match`. */
const anyMatch = (list: ReadonlyArray<Source>, re: RegExp): string | null => {
  for (const { f, text } of list) {
    const m = re.exec(text);
    if (m) return `${f}: ${m[0].trim().split("\n")[0] ?? ""}`;
  }
  return null;
};

interface Facts {
  readonly files: ReadonlyArray<string>;
  readonly ciFiles: ReadonlyArray<string>;
  readonly calledFiles: ReadonlySet<string>;
  readonly inCi: ReadonlyArray<Source>;
  readonly deps: ReadonlyArray<Source>;
  readonly scripts: ReadonlyMap<string, ReadonlyArray<Script>>;
}

/** One row for each technique: in CI, present, or not found, with its evidence. */
const rowsOf = ({ files, ciFiles, calledFiles, inCi, deps, scripts }: Facts): ReadonlyArray<Row> => {
  const commands = [...scripts].flatMap(([name, list]) => list.map((s) => ({ f: `${s.f} (${name})`, text: s.cmd })));
  return TECHNIQUES.flatMap(([stage, list]) =>
    list.map(([technique, d]): Row => {
      const ci = d.run ? anyMatch(inCi, d.run) : null;
      const file = d.file ? files.find((f) => !OWN.test(f) && d.file!.test(f) && (!isDoc(f) || /threat|runbook|on-?call|features\//i.test(f))) : undefined;
      // A test file that CI names by path runs in CI too.
      const byPath = file && d.file ? [...calledFiles].find((f) => !ciFiles.includes(f) && d.file!.test(f)) : undefined;
      const evidence = ci ?? byPath ?? (d.dep ? anyMatch(deps, d.dep) : null) ?? (d.run ? anyMatch(commands, d.run) : null) ?? file;
      return { stage, technique, state: ci || byPath ? "in CI" : evidence ? "present" : "not found", evidence: evidence ?? null };
    }),
  );
};

/** What the command prints, a line to each entry. */
const report = (ciFiles: ReadonlyArray<string>, rows: ReadonlyArray<Row>, json: boolean): ReadonlyArray<string> => {
  if (json) return [JSON.stringify({ ci: ciFiles, rows }, null, 2)];
  const count = (state: Row["state"]) => rows.filter((r) => r.state === state).length;
  return [
    `CI: ${ciFiles.join(", ") || "no CI file found"}`,
    ...TECHNIQUES.flatMap(([stage]) => [
      `\n${stage}`,
      ...rows.filter((x) => x.stage === stage).map((r) => `  ${r.state.padEnd(10)} ${r.technique.padEnd(22)} ${r.evidence ?? ""}`),
    ]),
    `\n${count("in CI")} in CI, ${count("present")} present but not seen in CI, ${count("not found")} not found.`,
    '"in CI" means that CI names it, not that it can fail. "present" may be a dependency that nothing uses. "not found" means that no file this tool knows shows it: look by hand. Monitoring after release is one row with Monitoring at release.',
  ];
};

const inventory = Effect.fnUntraced(function* (root: string, json: boolean) {
  const fs = yield* FileSystem.FileSystem;
  if (!(yield* fs.exists(root).pipe(Effect.orElseSucceed(() => false)))) return yield* stop(`no such folder: ${root}`);
  const files = yield* listFiles(root);
  if (files === null) return yield* stop(`${root} is not in a git repository`);
  const read = yield* makeReader(root);
  const { scripts, deps } = yield* readManifests(files, read);
  const { ciFiles, calledFiles, inCi } = yield* readCi(files, scripts, read);
  const rows = rowsOf({ files, ciFiles, calledFiles, inCi, deps, scripts });
  for (const line of report(ciFiles, rows, json)) yield* Console.log(line);
});

const usageMessage = (e: CliError.CliError) => (e._tag === "UnrecognizedOption" ? `unknown option ${e.option}` : e.message);

const command = Command.make(
  "inventory",
  {
    repos: Argument.String("repo").pipe(Argument.atLeast(0), Argument.withDescription("The folder to look at, in a git repository (default: the current folder). Further folders are ignored")),
    json: Flag.Boolean("json").pipe(Flag.withDefault(false), Flag.withDescription("Print JSON")),
  },
  ({ repos, json }) => inventory(repos[0] ?? ".", json),
).pipe(Command.withDescription("List which verification techniques a repo has, and whether CI runs them"));

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(
    // A usage error keeps its old short message and exit code 2, not the page of help.
    Effect.catch((e) => (CliError.isCliError(e) && e._tag === "ShowHelp" && e.errors[0] !== undefined ? stop(usageMessage(e.errors[0])) : Effect.fail(e))),
    Effect.tapError((e) => (e instanceof Stop ? Console.error(e.message) : Effect.void)),
    Effect.provide(CliOutput.layerPresenter({ present: (event) => (event._tag === "InvalidInvocation" ? Effect.void : CliOutput.defaultPresenter.present(event)) })),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
