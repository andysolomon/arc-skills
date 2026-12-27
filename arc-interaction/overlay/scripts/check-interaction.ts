#!/usr/bin/env node
// arc-interaction: checks the rules a style lint can't see. Part of `npm run check`.
//
//   node scripts/check-interaction.ts
//
// Motion is imported in one file. No other animation library and no React entry is
// imported anywhere. Spring numbers live in src/interaction/constants.ts only. Script moves
// only transform and opacity. Every Mount builds its resource inside Effect.acquireRelease.
// A file that drags uses pointer capture, and a stylesheet sets touch-action.
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, FileSystem, Path } from "effect"
import { CliConfig, CliError, CliOutput, Command } from "effect/cli"

/** One file under src/: its path from the app, and its text. */
export interface Source {
  readonly rel: string
  readonly text: string
}

// comments explain the rules, so they are not checked against them
export const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "")

const MOTION_FILE = "src/interaction/motion.ts"
const CONSTANTS_FILE = "src/interaction/constants.ts"
const BANNED =
  /from\s+["'](motion\/react[\w-]*|motion\/remix|framer-motion[\w/-]*|gsap[\w/-]*|animejs[\w/-]*|@react-spring\/[\w/-]+|popmotion|velocity-animate|react|react-dom[\w/-]*|@lucasmarkes\/hairline\/react)["']/g

/** What is wrong with the files under src/, and how many Mounts they define. */
export const interactionProblems = (files: ReadonlyArray<Source>): { readonly problems: Array<string>; readonly mounts: number } => {
  const scripts = files.filter((f) => f.rel.endsWith(".ts"))
  const styles = files.filter((f) => f.rel.endsWith(".css"))
  const problems: Array<string> = []

  for (const { rel, text } of scripts) {
    const src = code(text)
    for (const m of src.matchAll(BANNED)) problems.push(`${rel}: imports ${m[1]}. Only Motion's plain entry ("motion") and a figure's plain DOM entry are allowed`)
    if (/from\s+["']motion["']/.test(src) && rel !== MOTION_FILE) problems.push(`${rel}: imports "motion". Only ${MOTION_FILE} does; ask it for a spring by name`)
    if (rel !== CONSTANTS_FILE) {
      for (const m of src.matchAll(/\b(stiffness|damping|mass|bounce|visualDuration|restSpeed|restDelta)\s*:\s*-?[\d.]/g)) {
        problems.push(`${rel}: a spring number (${m[1]}) outside ${CONSTANTS_FILE}. Name it there and say why it exists`)
      }
    }
    // A gesture only moves transform and opacity. src/scene belongs to arc-3d: its token
    // probe sets an element's color to read the computed value, which is not motion, and
    // arc-3d's lint covers that directory. Skipping it here lets both overlays share an app.
    if (!rel.startsWith("src/scene/")) {
      for (const m of src.matchAll(/\.style\.(\w+)/g)) {
        if (!["transform", "opacity"].includes(m[1]!)) problems.push(`${rel}: script sets style.${m[1]}. Only transform and opacity move`)
      }
    }
    for (const m of src.matchAll(/animate\(\s*\w+\s*,\s*\{([^}]*)\}/g)) {
      for (const key of m[1]!.matchAll(/(?:^|,)\s*\[?([\w]+)\]?\s*:/g)) {
        if (!["x", "y", "opacity", "axis"].includes(key[1]!)) problems.push(`${rel}: animate() moves ${key[1]}. Only x, y (transform) and opacity`)
      }
    }
    if (/addEventListener\(\s*["']pointermove["']/.test(src) && !/setPointerCapture\(/.test(src)) {
      problems.push(`${rel}: listens for pointermove without setPointerCapture. A drag loses the pointer when it leaves the element`)
    }
    // each Mount.define / Mount.defineStream block, up to the next one
    for (const block of src.split(/(?=Mount\.define(?:Stream)?\()/).slice(1)) {
      const name = /Mount\.define(?:Stream)?\(\s*["']([\w-]+)["']/.exec(block)?.[1] ?? "(unnamed)"
      if (!/Effect\.acquireRelease\(/.test(block)) problems.push(`${rel}: Mount ${name} has no Effect.acquireRelease. Build its resource inside one, so the release runs when the element leaves`)
    }
  }
  const drags = scripts.some((f) => /setPointerCapture\(/.test(code(f.text)))
  if (drags && !styles.some((f) => /touch-action\s*:/.test(f.text))) {
    problems.push("a file drags with pointer capture, but no stylesheet sets touch-action. A sideways swipe will fight vertical scroll")
  }
  return { problems, mounts: scripts.reduce((n, f) => n + (code(f.text).match(/Mount\.define(?:Stream)?\(/g) ?? []).length, 0) }
}

const USAGE = "usage: node scripts/check-interaction.ts"

const command = Command.make(
  "check-interaction.ts",
  {},
  Effect.fnUntraced(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const root = path.join(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))), "..")
    // Every file under dir, a folder's entries in the order the system lists them.
    const walk = (dir: string): Effect.Effect<Array<string>, unknown> =>
      Effect.gen(function* () {
        const found: Array<string> = []
        for (const name of yield* fs.readDirectory(dir)) {
          const file = path.join(dir, name)
          if ((yield* fs.stat(file)).type === "Directory") found.push(...(yield* walk(file)))
          else found.push(file)
        }
        return found
      })
    const files: Array<Source> = []
    for (const file of yield* walk(path.join(root, "src"))) {
      // A file as it is, a leading byte order mark included.
      files.push({ rel: path.relative(root, file), text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(yield* fs.readFile(file)) })
    }
    const { problems, mounts } = interactionProblems(files)
    if (problems.length > 0) {
      yield* Console.log("FAIL interaction rules")
      for (const p of problems) yield* Console.log(`  ${p}`)
      process.exitCode = 1
    } else yield* Console.log(`ok  interaction: Motion in one file, spring numbers in one file, transform and opacity only, ${mounts} Mounts release what they acquire`)
  }),
).pipe(Command.withDescription("Check the rules a style lint can't see"))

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
