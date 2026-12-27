#!/usr/bin/env node
// Checks every skill against arc-creating-skill's rules:
//   - manual-only in Claude Code and Pi (disable-model-invocation) and in Codex
//     (agents/openai.yaml), unless it is listed in MODEL_INVOKED below
//   - a manual-only description is one short sentence for people, not a trigger list
//   - a skill that names another arc skill carries the handoff line
//   - steps have completion criteria, SKILL.md is under 200 lines, local links resolve
//
//   node scripts/check-skill-rules.ts [repo]
import { Console, Effect, Path } from "effect";
import { Argument, CliError, CliOutput, Command } from "effect/cli";
import { exists, folders, main, readText, repoRoot, stop } from "./lib.ts";

// Skills that may start by themselves. Empty on purpose: add a name only as a decision.
const MODEL_INVOKED: ReadonlyArray<string> = [];
const MAX_DESCRIPTION = 70;
const MAX_LINES = 200;

/** What a skill's files say, for the rules to read. */
interface Skill {
  readonly name: string;
  readonly text: string;
  readonly policy: string;
  readonly hasEvals: boolean;
  /** Whether each local link and `../skill/path` in the text exists, by the path it names. */
  readonly present: (target: string, from: "skill" | "repo") => boolean;
}

/** The parts of a SKILL.md: its frontmatter, its body, and a frontmatter field. */
const parts = (text: string) => {
  const [, front = "", body = ""] = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  const field = (key: string) => front.match(new RegExp(`^${key}:[ \\t]*(.*)$`, "m"))?.[1]?.trim();
  return { body, field };
};

/** What breaks the rules in a skill, given the names of all the skills and the handoff line. */
export const skillProblems = (skill: Skill, skills: ReadonlyArray<string>, handoff: string): ReadonlyArray<string> => {
  const { body, field } = parts(skill.text);
  const problems: Array<string> = [];
  const manual = field("disable-model-invocation") === "true";
  const codexManual = /^policy:\n(?:[ \t]+.*\n)*?[ \t]+allow_implicit_invocation:[ \t]*false[ \t]*$/m.test(skill.policy);
  const description = field("description") ?? "";
  const modelInvoked = MODEL_INVOKED.includes(skill.name);

  if (field("name") !== skill.name) problems.push(`name is ${JSON.stringify(field("name"))}, expected "${skill.name}"`);
  if (!description) problems.push("no description");
  if (modelInvoked) {
    if (manual || codexManual) problems.push("listed in MODEL_INVOKED but still has a manual-only switch");
  } else {
    if (!manual) problems.push("SKILL.md frontmatter lacks disable-model-invocation: true");
    if (!codexManual) problems.push("agents/openai.yaml lacks policy.allow_implicit_invocation: false");
    if (description.length > MAX_DESCRIPTION) problems.push(`description is ${description.length} characters, at most ${MAX_DESCRIPTION}`);
    if (/\b(use when|use whenever|trigger|when asked|do not use)\b/i.test(description)) problems.push("description has trigger wording");
  }

  const others = skills.filter((s) => s !== skill.name && new RegExp(`(?<![\\w-])${s}(?![\\w-])`).test(body));
  if (others.length && !modelInvoked && !body.split("\n").includes(handoff)) problems.push(`names ${others.join(", ")} without the handoff line from arc-creating-skill/INVOCATION.md`);
  if (!/\bcompletion\b|\bdone when\b/i.test(body)) problems.push("no completion criteria");
  const lines = skill.text.split("\n").length - 1;
  if (lines >= MAX_LINES) problems.push(`SKILL.md has ${lines} lines, keep it under ${MAX_LINES}`);

  const prose = body.replace(/```[\s\S]*?```/g, "");
  for (const [, target = ""] of prose.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
    if (/^[a-z]+:/i.test(target) || target.includes("<")) continue;
    if (!skill.present(target, "skill")) problems.push(`broken link: ${target}`);
  }
  for (const [, target = ""] of body.matchAll(/`\.\.\/([a-z0-9-]+\/[\w./-]+)`/g)) if (!skill.present(target, "repo")) problems.push(`broken path: ../${target}`);
  if (!skill.hasEvals) problems.push("no evals/evals.json");
  return problems;
};

/** Reads a skill's files, and which of the paths its text names exist. */
const readSkill = Effect.fnUntraced(function* (repo: string, name: string) {
  const path = yield* Path.Path;
  const dir = path.join(repo, name);
  const text = yield* readText(path.join(dir, "SKILL.md"));
  const policyFile = path.join(dir, "agents", "openai.yaml");
  const policy = (yield* exists(policyFile)) ? yield* readText(policyFile) : "";
  // Every path the text names is looked up now, so that the rules themselves stay plain functions.
  const found = new Map<string, boolean>();
  const prose = parts(text).body.replace(/```[\s\S]*?```/g, "");
  for (const [, target = ""] of prose.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) found.set(`skill ${target}`, yield* exists(path.join(dir, target)));
  for (const [, target = ""] of parts(text).body.matchAll(/`\.\.\/([a-z0-9-]+\/[\w./-]+)`/g)) found.set(`repo ${target}`, yield* exists(path.join(repo, target)));
  return {
    name, text, policy,
    hasEvals: yield* exists(path.join(dir, "evals", "evals.json")),
    present: (target, from) => found.get(`${from} ${target}`) ?? false,
  } satisfies Skill;
});

const check = Effect.fnUntraced(function* (repoArg: string | undefined) {
  const path = yield* Path.Path;
  const here = yield* repoRoot;
  const repo = repoArg ?? here;
  const handoff = (yield* readText(path.join(here, "arc-creating-skill", "INVOCATION.md"))).match(/^> (\*\*Handoffs:\*\*.*)$/m)?.[1];
  if (!handoff) return yield* Console.log("FAIL arc-creating-skill/INVOCATION.md no longer holds the handoff line").pipe(Effect.andThen(stop("", 1)));

  const skills: Array<string> = [];
  for (const name of yield* folders(repo)) if (yield* exists(path.join(repo, name, "SKILL.md"))) skills.push(name);
  let failed = 0;
  if (skills.length === 0) { yield* Console.log(`FAIL no skills found in ${repo}`); failed++; }

  for (const name of skills) {
    const problems = skillProblems(yield* readSkill(repo, name), skills, handoff);
    if (problems.length) { failed++; yield* Console.log(`FAIL ${name}`); for (const p of problems) yield* Console.log(`  ${p}`); }
  }
  yield* Console.log(failed ? `--- ${failed} of ${skills.length} skills break the rules` : `PASS all ${skills.length} skills follow arc-creating-skill`);
  if (failed) return yield* stop("", 1);
});

const command = Command.make(
  "check-skill-rules",
  { repos: Argument.String("repo").pipe(Argument.atLeast(0), Argument.withDescription("The folder of skills to check (default: this repo). Further folders are ignored")) },
  ({ repos }) => check(repos[0]),
).pipe(Command.withDescription("Check every skill against arc-creating-skill's rules"));

if (import.meta.main) {
  main(
    Command.run(command, { version: "0.1.0" }).pipe(
      // A usage error ends with its short message and exit code 2, not the page of help.
      Effect.catch((e) => (CliError.isCliError(e) && e._tag === "ShowHelp" && e.errors[0] !== undefined ? stop(e.errors[0]._tag === "UnrecognizedOption" ? `unknown option: ${e.errors[0].option}` : e.errors[0].message) : Effect.fail(e))),
      Effect.provide(CliOutput.layerPresenter({ present: (event) => (event._tag === "InvalidInvocation" ? Effect.void : CliOutput.defaultPresenter.present(event)) })),
    ),
  );
}
