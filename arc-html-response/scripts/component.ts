#!/usr/bin/env node
/**
 * Prints one or more blocks of the component kit without reading the whole file: the CSS between
 * its `/* component: name *\/` marker and the next one, then the markup between its
 * `<!-- component: name -->` comments. Copy the CSS into the page's <style> and the markup into
 * <main>, replacing the sample text.
 *
 *   node component.ts <name> [more names...]
 *   node component.ts --list
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { markFailed, reportFailure, skillDirectory } from "./lib.ts";

const namesPattern = /\/\* component: ([a-z0-9-]+)/g;

const printBlocks = (args: { readonly names: ReadonlyArray<string>; readonly list: boolean }) =>
  Effect.gen(function* () {
    if (args.names.length === 0 && !args.list) {
      yield* reportFailure("usage: component.ts <name> [more names...] | --list", 2);
      return;
    }
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const skillDir = yield* skillDirectory;
    const kit = yield* fs.readFileString(path.join(skillDir, "components.html"));
    const names = [...kit.matchAll(namesPattern)].map((match) => match[1]!);
    if (args.list) {
      for (const name of names) yield* Console.log(name);
      return;
    }
    const lines = kit.split("\n");
    let failed = false;
    for (const name of args.names) {
      const start = lines.findIndex(
        (line) => line.startsWith(`/* component: ${name} `) || line.startsWith(`/* component: ${name} */`),
      );
      if (start < 0) {
        yield* Console.error(`no component "${name}"; it has: ${names.join(", ")}. Charts come from the arc-chart skill`);
        failed = true;
        continue;
      }
      let end = lines.findIndex((line, i) => i > start && line.startsWith("/* component: "));
      if (end < 0) end = lines.length;
      const css = lines.slice(start, end).join("\n").trimEnd();
      const open = lines.findIndex((line) => new RegExp(`^\\s*<!-- component: ${name} -->`).test(line));
      let markup = "(no markup sample)";
      if (open >= 0) {
        const close = lines.findIndex((line, i) => i > open && line.includes(`<!-- /component: ${name} -->`));
        if (close >= 0) markup = lines.slice(open, close + 1).join("\n").trimEnd();
      }
      yield* Console.log(`=== component: ${name} ===\n${css}\n\n${markup}\n`);
    }
    if (failed) yield* markFailed(2);
  });

const componentCommand = Command.make(
  "component",
  {
    names: Argument.String("name").pipe(
      Argument.variadic({ min: 0 }),
      Argument.withDescription("Kit block name(s), or leave empty with --list"),
    ),
    list: Flag.Boolean("list").pipe(
      Flag.withDefault(false),
      Flag.withDescription("List every component name"),
    ),
  },
  printBlocks,
).pipe(Command.withDescription("Print one block of the arc-html-response component kit"));

Command.run(componentCommand, { version: "0.1.0" }).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
