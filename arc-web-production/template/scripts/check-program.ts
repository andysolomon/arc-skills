#!/usr/bin/env node
// Checks the program's shape: the rules the compiler can't see. Part of `npm run check`.
//
//   node scripts/check-program.ts [<src dir> [<test dir>]]
//
// - model.ts and main.ts are pure: no clock, randomness, timer, network, storage or DOM.
//   Each of those is a Command, so the Model replays from its Message log and the tests
//   run in Node. Only entry.ts touches `document`.
// - Messages are past-tense facts (ChangedDraft, SucceededSaveNote).
// - commands.ts uses relative URLs, and builds its HttpClient inside `execute`: one built at
//   module level makes the Command's requirement `unknown`, and the error points at `update`.
// - Every Command is named in a test. Story never runs a Command's body, so nothing else does.
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, FileSystem, Path } from "effect"
import { Argument, CliConfig, CliError, CliOutput, Command } from "effect/cli"

/** The source with comments and string contents blanked, same length, so offsets still give lines. */
export const code = (text: string, keepStrings = false): string =>
  text.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
    (m) => (keepStrings && !m.startsWith("/") ? m : m.replace(/[^\n]/g, " ")),
  )

const IMPURE =
  /\b(?:Date\.now\(|new Date\(|Math\.random\(|performance\.now\(|crypto\.|fetch\(|setTimeout\(|setInterval\(|localStorage\b|sessionStorage\b|document\.|window\.)/g
// The keys of defineMessageUnion({ ... }), at the first brace level.
const PAST =
  /^(?:[A-Z][a-z]*ed|Began|Chose|Drew|Fell|Found|Got|Held|Hid|Kept|Left|Lost|Made|Put|Ran|Read|Sent|Set|Shown|Spun|Took|Undid|Won)(?=[A-Z]|$)/

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length

/** What is wrong with one file, one line per match of `re`. */
const report = (file: string, text: string, re: RegExp, why: string): Array<string> =>
  [...text.matchAll(re)].map((m) => `src/${file}:${lineOf(text, m.index)}: ${m[0].trim()} ${why}`)

/** What is wrong with model.ts's Messages: each key of defineMessageUnion({ ... }) must be a past-tense fact. */
export const messageProblems = (model: string): Array<string> => {
  const text = code(model)
  const problems: Array<string> = []
  for (const m of text.matchAll(/defineMessageUnion\(\s*\{/g)) {
    let depth = 1
    const start = m.index + m[0].length
    for (let i = start; i < text.length && depth > 0; i++) {
      if (depth === 1) {
        const key = /^([A-Za-z_]\w*)\s*:/.exec(text.slice(i))
        if (key && /[\s{,]/.test(text[i - 1]!)) {
          if (!PAST.test(key[1]!)) problems.push(`src/model.ts:${lineOf(text, i)}: Message ${key[1]}: name it as a past-tense fact, such as ClickedRetry`)
          i += key[0].length - 1
          continue
        }
      }
      if ("{([".includes(text[i]!)) depth++
      else if ("})]".includes(text[i]!)) depth--
    }
  }
  return problems
}

/** What is wrong with commands.ts, given the text of every test file. */
export const commandProblems = (commands: string, tests: string): Array<string> => {
  const problems = [
    ...report("commands.ts", code(commands, true), /["'`]https?:\/\/[^"'`]*/g, ": use a relative URL, so the app talks to whatever served it"),
    ...report("commands.ts", code(commands), /^(?:export )?const \w+ = HttpClient\.\w+/gm, ": build the client inside `execute`, or the Command loses its type"),
  ]
  for (const [, name] of code(commands).matchAll(/^export const (\w+) = Command\.define\(/gm)) {
    if (!new RegExp(`\\b${name}\\b`).test(tests)) problems.push(`src/commands.ts: no test names the Command ${name}`)
  }
  return problems
}

/** The files of the program, each as its text or undefined when the app has none. */
export interface Program {
  readonly model: string | undefined
  readonly main: string | undefined
  readonly commands: string | undefined
  /** The text of every test file, joined. */
  readonly tests: string
}

export const programProblems = ({ model, main, commands, tests }: Program): Array<string> => [
  ...(model === undefined ? [] : report("model.ts", code(model), IMPURE, "is a side effect: make it a Command in commands.ts")),
  ...(main === undefined ? [] : report("main.ts", code(main), IMPURE, "is a side effect: make it a Command in commands.ts")),
  ...(model === undefined ? [] : messageProblems(model)),
  ...(commands === undefined ? [] : commandProblems(commands, tests)),
]

const USAGE = "usage: node scripts/check-program.ts [<src dir> [<test dir>]]"

const command = Command.make(
  "check-program.ts",
  {
    src: Argument.String("src").pipe(Argument.optional, Argument.withDescription("The app's source folder (default: src)")),
    test: Argument.String("test").pipe(Argument.optional, Argument.withDescription("The app's test folder (default: test)")),
  },
  Effect.fnUntraced(function* ({ src, test }) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const app = path.join(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))), "..")
    const srcDir = path.resolve(src._tag === "Some" ? src.value : path.join(app, "src"))
    const testDir = path.resolve(test._tag === "Some" ? test.value : path.join(app, "test"))
    // A file as it is, a leading byte order mark included.
    const read = (file: string) => fs.readFile(file).pipe(Effect.map((bytes) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)))
    const readIfThere = (file: string) => Effect.flatMap(fs.exists(file), (there) => (there ? read(file) : Effect.succeed(undefined)))
    const testFiles = (yield* fs.exists(testDir)) ? (yield* fs.readDirectory(testDir)).filter((f) => /\.(?:ts|mjs)$/.test(f)) : []
    const problems = programProblems({
      model: yield* readIfThere(path.join(srcDir, "model.ts")),
      main: yield* readIfThere(path.join(srcDir, "main.ts")),
      commands: yield* readIfThere(path.join(srcDir, "commands.ts")),
      tests: (yield* Effect.forEach(testFiles, (f) => read(path.join(testDir, f)))).map((text) => code(text)).join("\n"),
    })
    if (problems.length > 0) {
      yield* Console.log("FAIL program shape")
      for (const p of problems) yield* Console.log(`  ${p}`)
      process.exitCode = 1
    } else yield* Console.log("ok  program: pure model and view, past-tense Messages, every Command in a test")
  }),
).pipe(Command.withDescription("Check the program's shape: the rules the compiler can't see"))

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
