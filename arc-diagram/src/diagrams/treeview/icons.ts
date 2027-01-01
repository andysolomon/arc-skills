import type { TreeIconTone, TreeResolvedIcon } from "./model.ts";

export interface IconStrokePath {
  readonly kind: "path";
  readonly d: string;
  readonly fill?: "currentColor" | "none" | undefined;
  readonly stroke?: "currentColor" | "none" | undefined;
  readonly strokeWidth?: number | undefined;
  readonly fillRule?: "evenodd" | undefined;
}

export interface IconCircle {
  readonly kind: "circle";
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly fill?: "currentColor" | "none" | undefined;
  readonly stroke?: "currentColor" | "none" | undefined;
  readonly strokeWidth?: number | undefined;
}

export interface IconRect {
  readonly kind: "rect";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rx?: number | undefined;
  readonly fill?: "currentColor" | "none" | undefined;
  readonly stroke?: "currentColor" | "none" | undefined;
  readonly strokeWidth?: number | undefined;
}

export type IconPrimitive = IconStrokePath | IconCircle | IconRect;

export interface TreeIconGlyph {
  readonly id: string;
  readonly tone: TreeIconTone;
  /** Geometric primitives in a clean 14x14 coordinate box. */
  readonly primitives: ReadonlyArray<IconPrimitive>;
}

/**
 * Built-in crisp 14x14 vector icons for curated `treeView` diagrams.
 * Every icon uses `currentColor` so it inherits theme-verified semantic palette colors in both
 * light and dark modes, with zero hardcoded hex values.
 */
const GLYPHS: Readonly<Record<string, TreeIconGlyph>> = {
  folder: {
    id: "folder",
    tone: "folder",
    primitives: [
      {
        kind: "path",
        d: "M 1.5 3.5 A 1.2 1.2 0 0 1 2.7 2.3 L 5.3 2.3 A 1.2 1.2 0 0 1 6.15 2.65 L 7.2 3.7 L 11.3 3.7 A 1.2 1.2 0 0 1 12.5 4.9 L 12.5 10.5 A 1.2 1.2 0 0 1 11.3 11.7 L 2.7 11.7 A 1.2 1.2 0 0 1 1.5 10.5 Z",
        fill: "currentColor",
      },
    ],
  },
  file: {
    id: "file",
    tone: "file",
    primitives: [
      {
        kind: "path",
        d: "M 3.4 1.3 A 1.1 1.1 0 0 0 2.3 2.4 L 2.3 11.6 A 1.1 1.1 0 0 0 3.4 12.7 L 10.6 12.7 A 1.1 1.1 0 0 0 11.7 11.6 L 11.7 5.2 A 1.1 1.1 0 0 0 11.38 4.42 L 8.58 1.62 A 1.1 1.1 0 0 0 7.8 1.3 Z M 7.9 2.5 L 10.5 5.1 L 8.5 5.1 A 0.6 0.6 0 0 1 7.9 4.5 Z",
        fill: "currentColor",
        fillRule: "evenodd",
      },
    ],
  },
  react: {
    id: "react",
    tone: "tech",
    primitives: [
      { kind: "circle", cx: 7, cy: 7, r: 1.35, fill: "currentColor" },
      {
        kind: "path",
        d: "M 1.2 7 A 5.8 2.35 0 1 0 12.8 7 A 5.8 2.35 0 1 0 1.2 7 Z",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.05,
      },
      {
        kind: "path",
        d: "M 4.1 2.0 A 5.8 2.35 60 1 0 9.9 12.0 A 5.8 2.35 60 1 0 4.1 2.0 Z",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.05,
      },
      {
        kind: "path",
        d: "M 9.9 2.0 A 5.8 2.35 -60 1 0 4.1 12.0 A 5.8 2.35 -60 1 0 9.9 2.0 Z",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.05,
      },
    ],
  },
  typescript: {
    id: "typescript",
    tone: "tech",
    primitives: [
      { kind: "rect", x: 1.2, y: 1.2, width: 11.6, height: 11.6, rx: 2, fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      // Vector "T" + "S" strokes so rendering never depends on sub-9px text fonts.
      { kind: "path", d: "M 3.2 5.4 L 6.8 5.4 M 5.0 5.4 L 5.0 10.2", fill: "none", stroke: "currentColor", strokeWidth: 1.25 },
      {
        kind: "path",
        d: "M 10.8 6.1 C 10.4 5.5 9.6 5.3 8.9 5.5 C 8.2 5.7 7.9 6.2 8.0 6.8 C 8.1 7.4 8.7 7.6 9.5 7.8 C 10.4 8.0 10.9 8.4 10.9 9.1 C 10.9 9.9 10.1 10.3 9.2 10.3 C 8.4 10.3 7.8 9.9 7.6 9.3",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.15,
      },
    ],
  },
  javascript: {
    id: "javascript",
    tone: "tech",
    primitives: [
      { kind: "rect", x: 1.2, y: 1.2, width: 11.6, height: 11.6, rx: 2, fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      // Vector "J" + "S"
      { kind: "path", d: "M 6.0 5.2 L 6.0 8.9 C 6.0 9.9 5.3 10.3 4.4 10.2 C 3.8 10.1 3.4 9.7 3.3 9.2", fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      {
        kind: "path",
        d: "M 10.8 6.1 C 10.4 5.5 9.6 5.3 8.9 5.5 C 8.2 5.7 7.9 6.2 8.0 6.8 C 8.1 7.4 8.7 7.6 9.5 7.8 C 10.4 8.0 10.9 8.4 10.9 9.1 C 10.9 9.9 10.1 10.3 9.2 10.3 C 8.4 10.3 7.8 9.9 7.6 9.3",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.15,
      },
    ],
  },
  docker: {
    id: "docker",
    tone: "tech",
    primitives: [
      // Stacked container boxes
      { kind: "rect", x: 3.0, y: 4.9, width: 1.8, height: 1.6, rx: 0.25, fill: "currentColor" },
      { kind: "rect", x: 5.3, y: 4.9, width: 1.8, height: 1.6, rx: 0.25, fill: "currentColor" },
      { kind: "rect", x: 7.6, y: 4.9, width: 1.8, height: 1.6, rx: 0.25, fill: "currentColor" },
      { kind: "rect", x: 5.3, y: 2.8, width: 1.8, height: 1.6, rx: 0.25, fill: "currentColor" },
      { kind: "rect", x: 7.6, y: 2.8, width: 1.8, height: 1.6, rx: 0.25, fill: "currentColor" },
      // Whale hull + tail fin
      {
        kind: "path",
        d: "M 1.4 7.4 L 10.5 7.4 C 11.2 7.4 11.7 6.9 12.2 6.2 C 12.8 6.8 12.8 7.8 12.1 8.4 C 11.4 10.3 9.4 11.5 6.4 11.5 C 3.3 11.5 1.4 9.8 1.4 7.4 Z",
        fill: "currentColor",
      },
    ],
  },
  python: {
    id: "python",
    tone: "tech",
    primitives: [
      {
        kind: "path",
        d: "M 6.9 1.6 C 4.5 1.6 4.6 2.7 4.6 2.7 L 4.6 4.0 L 7.0 4.0 L 7.0 4.5 L 3.4 4.5 C 3.4 4.5 1.8 4.3 1.8 6.9 C 1.8 9.5 3.2 9.4 3.2 9.4 L 4.1 9.4 L 4.1 8.1 C 4.1 8.1 4.0 6.7 5.5 6.7 L 8.2 6.7 C 8.2 6.7 9.5 6.7 9.5 5.4 L 9.5 2.9 C 9.5 2.9 9.7 1.6 6.9 1.6 Z",
        fill: "currentColor",
      },
      {
        kind: "path",
        d: "M 7.1 12.4 C 9.5 12.4 9.4 11.3 9.4 11.3 L 9.4 10.0 L 7.0 10.0 L 7.0 9.5 L 10.6 9.5 C 10.6 9.5 12.2 9.7 12.2 7.1 C 12.2 4.5 10.8 4.6 10.8 4.6 L 9.9 4.6 L 9.9 5.9 C 9.9 5.9 10.0 7.3 8.5 7.3 L 5.8 7.3 C 5.8 7.3 4.5 7.3 4.5 8.6 L 4.5 11.1 C 4.5 11.1 4.3 12.4 7.1 12.4 Z",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.05,
      },
    ],
  },
  code: {
    id: "code",
    tone: "tech",
    primitives: [
      { kind: "path", d: "M 4.6 4.0 L 1.6 7.0 L 4.6 10.0 M 9.4 4.0 L 12.4 7.0 L 9.4 10.0 M 8.0 2.6 L 6.0 11.4", fill: "none", stroke: "currentColor", strokeWidth: 1.3 },
    ],
  },
  json: {
    id: "json",
    tone: "tech",
    primitives: [
      {
        kind: "path",
        d: "M 5.0 2.2 C 3.7 2.2 3.6 3.0 3.6 4.0 L 3.6 5.5 C 3.6 6.4 3.0 7.0 2.2 7.0 C 3.0 7.0 3.6 7.6 3.6 8.5 L 3.6 10.0 C 3.6 11.0 3.7 11.8 5.0 11.8",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.25,
      },
      {
        kind: "path",
        d: "M 9.0 2.2 C 10.3 2.2 10.4 3.0 10.4 4.0 L 10.4 5.5 C 10.4 6.4 11.0 7.0 11.8 7.0 C 11.0 7.0 10.4 7.6 10.4 8.5 L 10.4 10.0 C 10.4 11.0 10.3 11.8 9.0 11.8",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.25,
      },
    ],
  },
  markdown: {
    id: "markdown",
    tone: "tech",
    primitives: [
      { kind: "rect", x: 1.1, y: 2.8, width: 11.8, height: 8.4, rx: 1.6, fill: "none", stroke: "currentColor", strokeWidth: 1.15 },
      { kind: "path", d: "M 3.0 9.1 L 3.0 4.9 L 4.8 7.2 L 6.6 4.9 L 6.6 9.1 M 9.8 4.9 L 9.8 8.9 M 8.3 7.5 L 9.8 9.0 L 11.3 7.5", fill: "none", stroke: "currentColor", strokeWidth: 1.15 },
    ],
  },
  style: {
    id: "style",
    tone: "tech",
    primitives: [
      { kind: "path", d: "M 5.4 2.2 L 4.0 11.8 M 10.0 2.2 L 8.6 11.8 M 2.4 5.2 L 11.8 5.2 M 2.0 8.8 L 11.4 8.8", fill: "none", stroke: "currentColor", strokeWidth: 1.25 },
    ],
  },
  config: {
    id: "config",
    tone: "tech",
    primitives: [
      { kind: "circle", cx: 7, cy: 7, r: 2.2, fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      {
        kind: "path",
        d: "M 7 1.6 L 7 3.0 M 7 11.0 L 7 12.4 M 1.6 7 L 3.0 7 M 11.0 7 L 12.4 7 M 3.2 3.2 L 4.2 4.2 M 9.8 9.8 L 10.8 10.8 M 10.8 3.2 L 9.8 4.2 M 4.2 9.8 L 3.2 10.8",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.25,
      },
      { kind: "circle", cx: 7, cy: 7, r: 4.3, fill: "none", stroke: "currentColor", strokeWidth: 1.0 },
    ],
  },
  lock: {
    id: "lock",
    tone: "tech",
    primitives: [
      { kind: "rect", x: 2.6, y: 6.2, width: 8.8, height: 6.2, rx: 1.4, fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      { kind: "path", d: "M 4.4 6.2 L 4.4 4.3 A 2.6 2.6 0 0 1 9.6 4.3 L 9.6 6.2", fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      { kind: "circle", cx: 7, cy: 9.2, r: 0.9, fill: "currentColor" },
    ],
  },
  git: {
    id: "git",
    tone: "tech",
    primitives: [
      { kind: "circle", cx: 4.2, cy: 3.2, r: 1.4, fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      { kind: "circle", cx: 4.2, cy: 10.8, r: 1.4, fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      { kind: "circle", cx: 10.0, cy: 5.2, r: 1.4, fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      { kind: "path", d: "M 4.2 4.6 L 4.2 9.4 M 10.0 6.6 C 10.0 8.5 8.5 9.2 4.2 9.2", fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
    ],
  },
  terminal: {
    id: "terminal",
    tone: "tech",
    primitives: [
      { kind: "rect", x: 1.3, y: 2.2, width: 11.4, height: 9.6, rx: 1.6, fill: "none", stroke: "currentColor", strokeWidth: 1.15 },
      { kind: "path", d: "M 3.6 5.2 L 6.0 7.0 L 3.6 8.8 M 7.0 9.0 L 10.2 9.0", fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
    ],
  },
  database: {
    id: "database",
    tone: "tech",
    primitives: [
      {
        kind: "path",
        d: "M 2.4 3.4 A 4.6 1.6 0 1 0 11.6 3.4 A 4.6 1.6 0 1 0 2.4 3.4 Z M 2.4 3.4 L 2.4 10.6 A 4.6 1.6 0 0 0 11.6 10.6 L 11.6 3.4 M 2.4 7.0 A 4.6 1.6 0 0 0 11.6 7.0",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.15,
      },
    ],
  },
  image: {
    id: "image",
    tone: "tech",
    primitives: [
      { kind: "rect", x: 1.5, y: 2.2, width: 11.0, height: 9.6, rx: 1.5, fill: "none", stroke: "currentColor", strokeWidth: 1.15 },
      { kind: "circle", cx: 4.6, cy: 5.2, r: 1.0, fill: "currentColor" },
      { kind: "path", d: "M 2.3 10.4 L 5.6 7.3 L 7.8 9.2 L 9.8 6.8 L 11.8 10.4", fill: "none", stroke: "currentColor", strokeWidth: 1.15 },
    ],
  },
  chart: {
    id: "chart",
    tone: "tech",
    primitives: [
      { kind: "rect", x: 1.8, y: 7.4, width: 2.4, height: 4.8, rx: 0.5, fill: "currentColor" },
      { kind: "rect", x: 5.8, y: 2.4, width: 2.4, height: 9.8, rx: 0.5, fill: "currentColor" },
      { kind: "rect", x: 9.8, y: 5.0, width: 2.4, height: 7.2, rx: 0.5, fill: "currentColor" },
    ],
  },
  package: {
    id: "package",
    tone: "tech",
    primitives: [
      {
        kind: "path",
        d: "M 7.0 1.4 L 12.1 4.1 L 12.1 9.9 L 7.0 12.6 L 1.9 9.9 L 1.9 4.1 Z M 1.9 4.1 L 7.0 6.8 L 12.1 4.1 M 7.0 6.8 L 7.0 12.6",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.15,
      },
    ],
  },
  test: {
    id: "test",
    tone: "tech",
    primitives: [
      {
        kind: "path",
        d: "M 5.0 1.8 L 9.0 1.8 M 5.8 1.8 L 5.8 5.4 L 2.5 11.0 A 1.1 1.1 0 0 0 3.45 12.6 L 10.55 12.6 A 1.1 1.1 0 0 0 11.5 11.0 L 8.2 5.4 L 8.2 1.8 M 4.2 8.8 L 9.8 8.8",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.15,
      },
    ],
  },
  doc: {
    id: "doc",
    tone: "file",
    primitives: [
      { kind: "rect", x: 2.3, y: 1.4, width: 9.4, height: 11.2, rx: 1.4, fill: "none", stroke: "currentColor", strokeWidth: 1.15 },
      { kind: "path", d: "M 4.4 4.8 L 9.6 4.8 M 4.4 7.2 L 9.6 7.2 M 4.4 9.6 L 7.6 9.6", fill: "none", stroke: "currentColor", strokeWidth: 1.1 },
    ],
  },
  rocket: {
    id: "rocket",
    tone: "tech",
    primitives: [
      {
        kind: "path",
        d: "M 8.6 1.6 C 10.6 1.6 12.2 1.8 12.4 2.0 C 12.6 2.2 12.4 3.8 11.4 5.8 L 8.2 9.0 L 5.0 5.8 L 8.2 2.6 Z",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.15,
      },
      { kind: "circle", cx: 9.2, cy: 4.8, r: 0.9, fill: "currentColor" },
      { kind: "path", d: "M 5.0 5.8 L 2.6 6.2 L 4.0 8.2 M 8.2 9.0 L 7.8 11.4 L 5.8 10.0 M 4.2 9.8 L 2.2 11.8", fill: "none", stroke: "currentColor", strokeWidth: 1.15 },
    ],
  },
  palette: {
    id: "palette",
    tone: "tech",
    primitives: [
      {
        kind: "path",
        d: "M 7.0 1.6 A 5.4 5.4 0 1 0 10.4 11.2 C 11.1 10.7 10.8 9.6 10.0 9.6 L 9.2 9.6 A 1.3 1.3 0 0 1 9.2 7.0 L 11.1 7.0 A 1.3 1.3 0 0 0 12.4 5.7 A 5.4 5.4 0 0 0 7.0 1.6 Z",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.15,
      },
      { kind: "circle", cx: 4.5, cy: 6.0, r: 0.85, fill: "currentColor" },
      { kind: "circle", cx: 6.6, cy: 4.2, r: 0.85, fill: "currentColor" },
      { kind: "circle", cx: 9.2, cy: 4.6, r: 0.85, fill: "currentColor" },
      { kind: "circle", cx: 4.8, cy: 8.8, r: 0.85, fill: "currentColor" },
    ],
  },
  wrench: {
    id: "wrench",
    tone: "tech",
    primitives: [
      {
        kind: "path",
        d: "M 9.6 1.8 A 3.0 3.0 0 0 0 6.3 5.7 L 2.2 9.8 A 1.4 1.4 0 0 0 4.2 11.8 L 8.3 7.7 A 3.0 3.0 0 0 0 12.2 4.4 L 10.2 6.4 L 7.6 3.8 Z",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.15,
      },
    ],
  },
  bolt: {
    id: "bolt",
    tone: "tech",
    primitives: [
      { kind: "path", d: "M 7.8 1.4 L 3.0 7.6 L 6.8 7.6 L 6.0 12.6 L 11.0 6.4 L 7.2 6.4 Z", fill: "currentColor" },
    ],
  },
  unknown: {
    id: "unknown",
    tone: "unknown",
    primitives: [
      { kind: "rect", x: 1.5, y: 1.5, width: 11.0, height: 11.0, rx: 2, fill: "none", stroke: "currentColor", strokeWidth: 1.15 },
      { kind: "path", d: "M 5.4 5.2 A 1.6 1.6 0 1 1 7.8 6.6 C 7.2 6.9 7.0 7.3 7.0 8.1", fill: "none", stroke: "currentColor", strokeWidth: 1.2 },
      { kind: "circle", cx: 7.0, cy: 10.1, r: 0.75, fill: "currentColor" },
    ],
  },
};

const ALIASES: Readonly<Record<string, string>> = {
  folder: "folder",
  "folder-open": "folder",
  directory: "folder",
  dir: "folder",
  file: "file",
  "file-outline": "file",
  react: "react",
  reactjs: "react",
  tsx: "react",
  jsx: "react",
  typescript: "typescript",
  ts: "typescript",
  javascript: "javascript",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  node: "javascript",
  nodejs: "javascript",
  docker: "docker",
  dockerfile: "docker",
  container: "docker",
  python: "python",
  py: "python",
  code: "code",
  "file-code": "code",
  html: "code",
  html5: "code",
  xml: "code",
  rust: "code",
  rs: "code",
  go: "code",
  golang: "code",
  java: "code",
  cpp: "code",
  c: "code",
  json: "json",
  braces: "json",
  markdown: "markdown",
  md: "markdown",
  mdx: "markdown",
  css: "style",
  css3: "style",
  scss: "style",
  sass: "style",
  style: "style",
  yaml: "config",
  yml: "config",
  toml: "config",
  ini: "config",
  config: "config",
  cog: "config",
  settings: "config",
  gear: "config",
  env: "lock",
  dotenv: "lock",
  lock: "lock",
  key: "lock",
  secret: "lock",
  shield: "lock",
  git: "git",
  gitignore: "git",
  branch: "git",
  shell: "terminal",
  sh: "terminal",
  bash: "terminal",
  zsh: "terminal",
  terminal: "terminal",
  console: "terminal",
  database: "database",
  db: "database",
  sql: "database",
  sqlite: "database",
  postgres: "database",
  postgresql: "database",
  image: "image",
  img: "image",
  svg: "image",
  png: "image",
  photo: "image",
  media: "image",
  chart: "chart",
  "chart-bar": "chart",
  "bar-chart": "chart",
  analytics: "chart",
  graph: "chart",
  binary: "chart",
  bin: "chart",
  model: "chart",
  data: "chart",
  tensorflow: "chart",
  pytorch: "chart",
  cpu: "chart",
  chip: "chart",
  package: "package",
  npm: "package",
  pnpm: "package",
  yarn: "package",
  box: "package",
  cube: "package",
  archive: "package",
  test: "test",
  spec: "test",
  flask: "test",
  beaker: "test",
  vitest: "test",
  jest: "test",
  pdf: "doc",
  doc: "doc",
  document: "doc",
  text: "doc",
  "file-text": "doc",
  rocket: "rocket",
  launch: "rocket",
  palette: "palette",
  design: "palette",
  ui: "palette",
  wrench: "wrench",
  tool: "wrench",
  tools: "wrench",
  utils: "wrench",
  bolt: "bolt",
  lightning: "bolt",
  vite: "bolt",
};

/** Maps common leading Unicode emoji icons in filenames to crisp theme-aware vector glyphs. */
const EMOJI_GLYPHS: Readonly<Record<string, string>> = {
  "🚀": "rocket",
  "📦": "package",
  "🎨": "palette",
  "🔧": "wrench",
  "🛠️": "wrench",
  "🛠": "wrench",
  "🧪": "test",
  "📝": "doc",
  "📄": "file",
  "📃": "doc",
  "📁": "folder",
  "📂": "folder",
  "⚙️": "config",
  "⚙": "config",
  "🔒": "lock",
  "🔐": "lock",
  "🔑": "lock",
  "🛡️": "lock",
  "🛡": "lock",
  "🐳": "docker",
  "🗄️": "database",
  "🗄": "database",
  "🖼️": "image",
  "🖼": "image",
  "📊": "chart",
  "📈": "chart",
  "💻": "terminal",
  "⚡": "bolt",
  "🌿": "git",
  "🔀": "git",
};

const LEADING_EMOJI_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Extracts a recognized leading Unicode emoji icon (e.g. `"🚀 rocket-app"` -> rocket glyph +
 * `"rocket-app"`) so SVG and resvg PNG render crisp theme-matched vector icons instead of missing
 * color-emoji bitmap boxes.
 */
export const extractLeadingEmojiIcon = (
  label: string,
): { readonly icon: TreeResolvedIcon; readonly rest: string } | undefined => {
  const iter = LEADING_EMOJI_SEGMENTER.segment(label)[Symbol.iterator]();
  const first = iter.next().value;
  if (first === undefined) return undefined;
  const glyphId = EMOJI_GLYPHS[first.segment];
  if (glyphId === undefined) return undefined;
  const after = label.slice(first.segment.length);
  if (!/^\s+\S/.test(after)) return undefined;
  const glyph = GLYPHS[glyphId]!;
  return {
    icon: { raw: `emoji:${glyphId}`, glyph: glyph.id, tone: glyph.tone },
    rest: after.trimStart(),
  };
};

const normalizeIconKey = (qualified: string): string => {
  const colon = qualified.indexOf(":");
  const base = (colon >= 0 ? qualified.slice(colon + 1) : qualified).trim().toLowerCase();
  if (ALIASES[base] !== undefined) return ALIASES[base]!;
  const stripped = base
    .replace(/^(?:file-type-|file-|language-|brand-|logo-)/, "")
    .replace(/(?:-icon|-official|-solid|-outline|-line|-filled|-alt)$/, "");
  if (ALIASES[stripped] !== undefined) return ALIASES[stripped]!;
  // Fall back to matching the first or last dash-delimited word when it names a known tech/icon.
  for (const part of stripped.split("-")) {
    if (ALIASES[part] !== undefined) return ALIASES[part]!;
  }
  return "unknown";
};

export const resolveTreeIcon = (qualified: string): TreeResolvedIcon => {
  const glyphId = normalizeIconKey(qualified);
  const glyph = GLYPHS[glyphId] ?? GLYPHS["unknown"]!;
  return { raw: qualified, glyph: glyph.id, tone: glyph.tone };
};

export const getTreeIconGlyph = (glyphId: string): TreeIconGlyph =>
  GLYPHS[glyphId] ?? GLYPHS["unknown"]!;
