# Techniques

After the chart by Cindy Sridharan (@copyconstruct) of techniques before and in production. Each line: what it sees, and what it misses.

## Pre-production

- **Unit tests**: one piece's rules and edge cases. Miss everything between pieces, and the author's misreading of the request.
- **Functional tests**: a feature through its public interface. Miss real load, real data and other services.
- **Component tests**: one service or screen with its neighbours faked. Miss that the fakes are wrong.
- **Fuzz tests**: crashes, hangs and leaks on inputs nobody would write. Miss wrong answers, unless there is a law to check against.
- **Property based tests**: a law over many generated inputs, with a small failing case. Miss laws nobody stated, and inputs the generator never makes.
- **Formal verification**: every order of events in a model (TLA+), or every input (Lean, Kani, CBMC, Dafny). Misses what the model leaves out, and code that nothing ties to it. `arc-formal-verification`.
- **Static analysis**: types, unsafe flows, known bad patterns, without running. Misses intent, and buries people in warnings when nobody owns them.
- **Mutation tests**: tests that stay green on broken code. The best check of tests an agent wrote. Slow: run it on changed files.
- **Coverage tests**: code that no test ran. A covered line can still be checked by nothing. Never a target.
- **Benchmark tests**: a hot path's cost against a stored number. Noisy on shared machines: compare ratios on one run.
- **Contract tests**: both sides of an interface agree, without running both. Miss meaning: the same field with another unit.
- **Lint tests**: style, and a few real bugs. Misses nearly everything, for nearly nothing.
- **Acceptance tests**: the request was met, in the requester's words. Written from the request, before the code.
- **Regression tests**: one past bug. Written red first, from the report.
- **Smoke tests**: it starts and does the main thing. Run after a deploy as well.
- **Usability tests**: people can do it. Only people show this.
- **UI/UX tests**: what is on the screen, by role and name, in each state, with a keyboard and at each width. Screenshots for looks. `arc-feature-map`.
- **Penetration tests**: what an attacker can do, by someone who is allowed to try. Scope and permission in writing.
- **Threat modeling**: what could be attacked and which rule stops it, before code. Each rule then needs a test.
- **Performance tests**: the whole path against a budget, with data of real size.

## Deploy

New code on production machines that takes no user traffic yet.

- **Integration tests**: real services together, with their real config and permissions.
- **Tap compare**: the same request to the old and new code, and the answers compared. Needs reads, or writes that can be thrown away.
- **Load tests**: behaviour at a multiple of real traffic. On shared systems, only with agreement.
- **Shadowing**: a copy of real traffic to the new code, whose answers nobody gets. Its writes must go nowhere.
- **Config tests**: the config as deployed parses, has no unknown keys and points where it should.
- **Soak tests**: leaks and slow decay, over hours at steady load.

## Release

Users reach it, a few at a time.

- **Canarying**: a small share of real traffic, compared with the rest on numbers chosen before. Needs enough traffic to show a difference.
- **Monitoring**: the few numbers that say users are served, with a value that stops the release.
- **Traffic shaping**: who gets it, how fast, and back again.
- **Feature flagging**: release apart from deploy, with an off switch. Both sides need checks, and each flag an end date.
- **Exception tracking**: new errors by release. Sees loud failures, not wrong answers.

## Post release

- **Teeing**: production traffic copied to another system, to try it or to replay later. Mind personal data.
- **Profiling**: where time and memory go under real work.
- **Logs/events**: what happened to one request or one person. Only what was written down, and never secrets.
- **Chaos testing**: a dependency dies and users still get served. With agreement, a small blast radius and a stop button.
- **Monitoring**: that it still works next month.
- **A/B tests**: which version does better for people. The measure is chosen first. Not a bug check.
- **Tracing**: where a request went, and which hop was slow or failed.
- **Dynamic exploration**: asking new questions of live data, when nobody knew to set an alert.
- **Real user monitoring**: what people's own devices and networks did.
- **Auditing**: who did what, kept where they can't change it. Finds what no error showed.
- **Oncall experience**: what wakes people. Each page that needed nobody is a bug in the alert, and each surprise is a missing check.
