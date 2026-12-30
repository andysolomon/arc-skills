/**
 * Shared test runner utilities for arc-html-response tests (Node 24.2+).
 * Keeps package installation and typechecking in plain Node so a test entrypoint
 * can bootstrap `node_modules/effect` before invoking the Effect TS scripts.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SKILL_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

export interface CmdResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly out: string;
}

export const runCmd = (
  cmd: string,
  args: ReadonlyArray<string>,
  opts: { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv } = {},
): CmdResult => {
  const res = spawnSync(cmd, [...args], {
    encoding: "utf8",
    cwd: opts.cwd,
    env: opts.env ?? process.env,
  });
  const stdout = res.stdout ?? "";
  const stderr = res.stderr ?? "";
  return {
    code: res.status ?? 1,
    stdout,
    stderr,
    out: `${stdout}${stderr}`,
  };
};

export const needPackages = (dir: string, label: string): void => {
  if (existsSync(join(dir, "node_modules", "effect"))) return;
  const res = runCmd("npm", ["ci", "--no-audit", "--no-fund"], { cwd: dir });
  if (res.code !== 0) {
    if (process.env.CI) {
      console.error(`FAIL cannot install the packages of ${dir}`);
      process.exit(1);
    }
    console.log(`SKIP ${label} (run npm install in ${dir})`);
    process.exit(0);
  }
};

export const typecheck = (dir: string): void => {
  const res = runCmd("npm", ["run", "typecheck", "--silent"], { cwd: dir });
  if (res.code !== 0) {
    console.error(`FAIL typecheck of ${dir}`);
    if (res.out.trim()) console.error(res.out.trim());
    process.exit(1);
  }
};

export const withTempDir = <T>(prefix: string, fn: (dir: string) => T): T => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

export interface Suite {
  readonly ok: (label: string) => void;
  readonly no: (label: string, detail?: string) => void;
  readonly check: (label: string, wantCode: number, needle: string, cmd: string, args: ReadonlyArray<string>, env?: NodeJS.ProcessEnv) => void;
  readonly finish: () => never;
}

export const createSuite = (): Suite => {
  let pass = 0;
  let fail = 0;
  const ok = (label: string) => {
    console.log(`PASS ${label}`);
    pass += 1;
  };
  const no = (label: string, detail?: string) => {
    console.log(`FAIL ${label}`);
    if (detail) {
      for (const line of detail.trim().split("\n").slice(0, 12)) console.log(`  ${line}`);
    }
    fail += 1;
  };
  const check = (
    label: string,
    wantCode: number,
    needle: string,
    cmd: string,
    args: ReadonlyArray<string>,
    env?: NodeJS.ProcessEnv,
  ) => {
    const res = runCmd(cmd, args, env ? { env } : {});
    if (res.code !== wantCode) {
      no(`${label}: exit ${res.code}, want ${wantCode}`, res.out);
      return;
    }
    if (needle && !res.out.includes(needle)) {
      no(`${label}: output lacks '${needle}'`, res.out);
      return;
    }
    ok(label);
  };
  const finish = (): never => {
    console.log(`--- ${pass} passed, ${fail} failed`);
    process.exit(fail === 0 ? 0 : 1);
  };
  return { ok, no, check, finish };
};
