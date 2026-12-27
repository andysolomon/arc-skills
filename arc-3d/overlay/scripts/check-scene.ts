#!/usr/bin/env node
// Checks the scene code against arc-3d's rules. Part of `npm run check`.
//
//   node scripts/check-scene.ts
//
// The style lint (check-styles.ts) reads CSS, so it can't see a colour written in
// TypeScript. This reads src/scene/*.ts and src/app.ts and fails on:
//   - a colour literal: the scene's colours come from tokens.ts, which reads tokens.css;
//   - three.js imported anywhere but scene.ts, or imported whole (`import * as THREE`);
//   - text drawn on the canvas: text stays HTML;
//   - three.js's always-on loop (setAnimationLoop): the scene renders on demand;
//   - a `three` version in package.json that is not an exact pin.
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, FileSystem, Path } from "effect"
import { CliConfig, CliError, CliOutput, Command } from "effect/cli"

/** What is wrong with one file of scene code. `file` is its path from the app, such as src/scene/view.ts. */
export const fileProblems = (file: string, source: string): Array<string> => {
  // Comments may name colours as examples; code may not.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/.*$/gm, "$1")
  const problems: Array<string> = []
  const lineOf = (i: number) => code.slice(0, i).split("\n").length
  const each = (re: RegExp, msg: (m: RegExpExecArray) => string) => {
    for (const m of code.matchAll(re)) problems.push(`${file}:${lineOf(m.index)}: ${msg(m)}`)
  }

  each(/["'`]#[0-9a-fA-F]{3,8}["'`]/g, (m) => `colour ${m[0]}: read it from a token in tokens.ts`)
  each(/\b0x[0-9a-fA-F]{6}\b/g, (m) => `colour ${m[0]}: read it from a token in tokens.ts`)
  each(/["'`](?:rgba?|hsla?|oklch|oklab|lab|lch|color-mix)\(/g, (m) => `colour function ${m[0]}…: read it from a token in tokens.ts`)
  each(/["'`](?:white|black|red|blue|green|gray|grey|orange|yellow|purple|pink)["'`]/g, (m) => `named colour ${m[0]}: read it from a token in tokens.ts`)
  each(/\.(?:setHex|setStyle|setColorName|setHSL)\(/g, (m) => `${m[0]}…): set colours with the Palette from tokens.ts`)
  each(/new Color\(\s*[^)\s]/g, () => "new Color(<value>): start empty and paint it from the Palette")
  each(/\b(?:fillText|strokeText|TextGeometry|CanvasTexture)\b/g, (m) => `${m[0]}: text stays HTML, next to the canvas`)
  each(/\bsetAnimationLoop\(/g, () => "setAnimationLoop: render on demand, and stop when nothing changes")

  for (const m of code.matchAll(/import\s+([^;]*?)\s+from\s+["']three(?:\/[^"']*)?["']/g)) {
    const at = `${file}:${lineOf(m.index)}`
    if (file !== "src/scene/scene.ts") problems.push(`${at}: three.js is imported outside scene.ts: keep it in the one file the Mount loads on demand`)
    if (!/^(?:type\s+)?\{/.test(m[1]!.trim())) problems.push(`${at}: import only the names the scene uses, not the whole module`)
  }
  if (file !== "src/scene/mount.ts" && /import\(\s*["']\.\/scene\.ts["']\s*\)/.test(code)) problems.push(`${file}: only mount.ts loads scene.ts`)
  if (file !== "src/scene/scene.ts" && /from\s+["']\.\/scene\.ts["']/.test(code)) problems.push(`${file}: a static import of scene.ts pulls three.js into the first chunk and into the Node tests`)
  return problems
}

/** What is wrong with the versions of three and @types/three in package.json. */
export const pinProblems = (pkg: { readonly dependencies?: Record<string, string>; readonly devDependencies?: Record<string, string> }): Array<string> => {
  const problems: Array<string> = []
  for (const [name, version] of [["three", pkg.dependencies?.three], ["@types/three", pkg.devDependencies?.["@types/three"]]] as const) {
    if (version === undefined) problems.push(`package.json: ${name} is missing`)
    else if (!/^\d+\.\d+\.\d+$/.test(version)) problems.push(`package.json: ${name} is "${version}": pin it exactly (npm install --save-exact)`)
  }
  return problems
}

const USAGE = "usage: node scripts/check-scene.ts"

const command = Command.make(
  "check-scene.ts",
  {},
  Effect.fnUntraced(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const root = path.join(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))), "..")
    // A file as it is, a leading byte order mark included.
    const read = (file: string) => fs.readFile(path.join(root, file)).pipe(Effect.map((bytes) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)))
    const files = [...(yield* fs.readDirectory(path.join(root, "src", "scene"))).filter((f) => f.endsWith(".ts")).map((f) => `src/scene/${f}`), "src/app.ts"]
    const problems: Array<string> = []
    for (const file of files) problems.push(...fileProblems(file, yield* read(file)))
    problems.push(...pinProblems(JSON.parse(yield* read("package.json"))))
    if (problems.length > 0) {
      yield* Console.log("FAIL scene")
      for (const p of problems) yield* Console.log(`  ${p}`)
      process.exitCode = 1
    } else yield* Console.log(`ok  scene: ${files.length} files, no colour literal, three.js only in scene.ts, exact pins`)
  }),
).pipe(Command.withDescription("Check the scene code against arc-3d's rules"))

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
