/** Finds and loads extensions on this machine. `src/extension.ts` says where from. */
import { registerHooks } from "node:module";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Duration, Effect, FileSystem, Path, type PlatformError } from "effect";
import { BUILT_IN, extend, type Registry } from "../diagrams/registry.ts";
import { recorder, type Contribution, type Extension } from "../extension.ts";

export interface LoadedExtension extends Contribution {
  readonly path: string;
  readonly from: "user" | "project" | "flag";
}

export interface Extensions {
  readonly registry: Registry;
  readonly loaded: ReadonlyArray<LoadedExtension>;
  /** Which extensions were left out or replaced, and why. */
  readonly warnings: ReadonlyArray<string>;
}

const START = Duration.seconds(10);

/** An extension can be anywhere on disk, and still has to share this process's arc-diagram and Effect. */
const shareModules = (() => {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    registerHooks({
      resolve: (specifier, context, next) =>
        next(specifier, /^(arc-diagram|effect)(\/|$)/.test(specifier) ? { ...context, parentURL: import.meta.url } : context),
    });
  };
})();

const baseDir = (path: Path.Path, variable: string, ...otherwise: ReadonlyArray<string>): string => {
  const set = process.env[variable] ?? "";
  return path.join(path.isAbsolute(set) ? set : path.join(homedir(), ...otherwise), "arc-diagram");
};

const entriesOf = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (!(yield* fs.exists(dir))) return [];
    const files = (yield* fs.readDirectory(dir))
      .filter((name) => !name.startsWith(".") && !name.endsWith(".d.ts") && name !== "node_modules")
      .sort()
      .map((name) => (name.endsWith(".ts") ? path.join(dir, name) : path.join(dir, name, "index.ts")));
    // `package.json/index.ts` is an error to look for, not only absent
    return yield* Effect.filter(files, (file) => fs.exists(file).pipe(Effect.catch(() => Effect.succeed(false))));
  });

/** The project a file or folder is in, when it has extensions: the nearest folder above with `.arc-diagram/extensions`. */
export const projectOf = (start: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    let dir = path.resolve(start);
    while (true) {
      if (yield* fs.exists(path.join(dir, ".arc-diagram", "extensions"))) return yield* fs.realPath(dir);
      const up = path.dirname(dir);
      if (up === dir) return undefined;
      dir = up;
    }
  });

const trustFile = Effect.map(Path.Path, (path) => path.join(baseDir(path, "XDG_STATE_HOME", ".local", "state"), "trusted-projects.json"));

const trusted = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const read: unknown = yield* fs.readFileString(yield* trustFile).pipe(
    Effect.flatMap((text) => Effect.try((): unknown => JSON.parse(text))),
    Effect.catch(() => Effect.succeed([])),
  );
  return new Set(Array.isArray(read) ? read.filter((p) => typeof p === "string") : []);
});

/** Remembers on this machine whether a project's extensions may run. */
export const setTrust = (project: string, trust: boolean) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const file = yield* trustFile;
    const projects = yield* trusted;
    if (trust) projects.add(project);
    else projects.delete(project);
    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(file, `${JSON.stringify([...projects].sort(), null, 2)}\n`);
  });

const load = (file: string): Effect.Effect<Contribution, Error> =>
  Effect.tryPromise({
    try: async () => {
      shareModules();
      const { default: register } = (await import(pathToFileURL(file).href)) as { readonly default?: Extension };
      if (typeof register !== "function") throw new Error("it has no default export that is a function");
      const { api, contribution } = recorder();
      await register(api);
      return contribution;
    },
    catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
  }).pipe(
    Effect.timeoutOrElse({
      duration: START,
      orElse: () => Effect.fail(new Error(`it was still starting after ${Duration.toSeconds(START)} seconds`)),
    }),
  );

export interface LoadOptions {
  /** Files or folders of `--extension`. They have to load, since they were asked for by name. */
  readonly files?: ReadonlyArray<string> | undefined;
  /** Only the files above, and nothing from the user's or the project's folder. */
  readonly only?: boolean | undefined;
  /** The folder of the diagram. Its project is looked for first, then the current folder's. */
  readonly near?: string | undefined;
}

export const loadExtensions = (
  options: LoadOptions = {},
): Effect.Effect<Extensions, Error | PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const warnings: Array<string> = [];
    const found: Array<{ readonly path: string; readonly from: LoadedExtension["from"] }> = [];

    if (options.only !== true) {
      for (const file of yield* entriesOf(path.join(baseDir(path, "XDG_CONFIG_HOME", ".config"), "extensions"))) found.push({ path: file, from: "user" });
      const near = options.near === undefined ? undefined : yield* projectOf(options.near);
      const project = near ?? (yield* projectOf("."));
      if (project !== undefined) {
        const files = yield* entriesOf(path.join(project, ".arc-diagram", "extensions"));
        if (files.length === 0 || (yield* trusted).has(project)) for (const file of files) found.push({ path: file, from: "project" });
        else {
          warnings.push(
            `Left out the extensions in ${path.join(project, ".arc-diagram", "extensions")}, because that project isn't trusted. ` +
              `They run with your permissions. Once you have read them: node "${fileURLToPath(new URL("../cli.ts", import.meta.url))}" extensions trust "${project}"`,
          );
        }
      }
    }
    for (const file of options.files ?? []) {
      const full = path.resolve(file);
      const folder = (yield* fs.exists(full)) && (yield* fs.stat(full)).type === "Directory";
      found.push({ path: folder ? path.join(full, "index.ts") : full, from: "flag" });
    }

    const loaded: Array<LoadedExtension> = [];
    const owner = new Map<string, string>();
    const files = new Set<string>();
    for (const extension of found) {
      const real = yield* fs.realPath(extension.path).pipe(Effect.catch(() => Effect.succeed(extension.path)));
      if (files.has(real)) continue;
      files.add(real);
      const result = yield* load(extension.path).pipe(Effect.result);
      if (result._tag === "Failure") {
        const why = `${extension.path}: ${result.failure.message}`;
        if (extension.from === "flag") return yield* Effect.fail(new Error(`Can't load ${why}`));
        warnings.push(`Left out ${why}`);
        continue;
      }
      const { diagrams, themes } = result.success;
      const names = [...diagrams.flatMap((d) => d.types.map((t) => `diagram type ${t}`)), ...themes.map((t) => `theme ${t.name}`)];
      if (names.length === 0) warnings.push(`${extension.path} registers nothing.`);
      for (const name of new Set(names)) {
        const before = owner.get(name);
        if (before !== undefined) warnings.push(`${extension.path} replaces the ${name} of ${before}.`);
        owner.set(name, extension.path);
      }
      loaded.push({ ...extension, diagrams, themes });
    }
    return { registry: extend(BUILT_IN, loaded), loaded, warnings };
  });
