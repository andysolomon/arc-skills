import { Effect } from "effect";
import { CuratedRenderUnsupportedError } from "../../errors.ts";
import type { ActorAnnotation, ArcAnnotations } from "../../parser/annotations.ts";
import { decodeEntities } from "../shared/text.ts";
import { extractLeadingEmojiIcon, resolveTreeIcon } from "./icons.ts";
import {
  MAX_CURATED_TREE_NODES,
  type TreeModel,
  type TreeNode,
  type TreeResolvedIcon,
  type TreeTextRun,
} from "./model.ts";

export interface MermaidTreeViewConfig {
  readonly showIcons?: boolean | undefined;
  readonly defaultIconPack?: string | undefined;
  readonly filenameIcons?: Readonly<Record<string, string>> | undefined;
  readonly extensionIcons?: Readonly<Record<string, string>> | undefined;
}

export interface NormalizeTreeViewOptions {
  readonly title?: string | undefined;
  readonly eyebrow?: string | undefined;
  readonly config?: MermaidTreeViewConfig | undefined;
}

interface RawTreeNode {
  readonly name?: unknown;
  readonly directory?: unknown;
  readonly depth?: unknown;
  readonly children?: unknown;
  readonly astId?: unknown;
  readonly markdown?: unknown;
  readonly icon?: unknown;
  readonly cssClass?: unknown;
  readonly description?: unknown;
}

interface RawTreeViewModel {
  readonly roots?: unknown;
  readonly nodes?: unknown;
  readonly title?: unknown;
  readonly accTitle?: unknown;
  readonly accDescr?: unknown;
}

const BUILTIN_ICON_PACK = "mermaid-treeview";
const BUILTIN_ICONS = new Set(["file", "folder"]);

const unsupported = (reason: string) =>
  Effect.fail(new CuratedRenderUnsupportedError({ diagramType: "treeView", reason }));

const own = (map: Readonly<Record<string, string>> | undefined, key: string): string | undefined =>
  map !== undefined && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;

const detectConfiguredIcon = (
  name: string,
  config: MermaidTreeViewConfig,
): string | undefined => {
  const byName = own(config.filenameIcons, name);
  if (byName !== undefined && byName !== "") return byName;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return undefined;
  const ext = name.slice(dot).toLowerCase();
  return own(config.extensionIcons, ext) ?? own(config.extensionIcons, ext.slice(1));
};

const qualifyIcon = (icon: string, defaultIconPack: string): string => {
  if (icon.includes(":")) return icon;
  if (BUILTIN_ICONS.has(icon) || defaultIconPack === "") return `${BUILTIN_ICON_PACK}:${icon}`;
  return `${defaultIconPack}:${icon}`;
};

const resolveRawIconName = (
  name: string,
  directory: boolean,
  explicitIcon: string | undefined,
  config: MermaidTreeViewConfig,
): string | undefined => {
  if (explicitIcon === "none") return undefined;
  const defaultPack = config.defaultIconPack ?? "";
  if (explicitIcon !== undefined && explicitIcon !== "") {
    return qualifyIcon(explicitIcon, defaultPack);
  }
  if (config.showIcons !== true) return undefined;
  if (!directory) {
    const detected = detectConfiguredIcon(name, config);
    if (detected === "none") return undefined;
    if (detected !== undefined && detected !== "") return qualifyIcon(detected, defaultPack);
  }
  return `${BUILTIN_ICON_PACK}:${directory ? "folder" : "file"}`;
};

/** Parses lightweight inline markdown (`**bold**`, `*italic*`, `_italic_`, `` `code` ``) into runs. */
export const parseMarkdownRuns = (raw: string): ReadonlyArray<TreeTextRun> => {
  const inner = raw.length >= 2 && raw.startsWith("`") && raw.endsWith("`") ? raw.slice(1, -1) : raw;
  const decoded = decodeEntities(inner);
  const runs: Array<TreeTextRun> = [];
  const pattern = /(\*\*([^*\n]+)\*\*|`([^`\n]+)`|\*([^*\n]+)\*|_([^_\n]+)_)/g;
  let last = 0;
  for (const match of decoded.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) runs.push({ text: decoded.slice(last, start) });
    if (match[2] !== undefined) runs.push({ text: match[2], bold: true });
    else if (match[3] !== undefined) runs.push({ text: match[3], code: true });
    else if (match[4] !== undefined) runs.push({ text: match[4], italic: true });
    else if (match[5] !== undefined) runs.push({ text: match[5], italic: true });
    last = start + match[0].length;
  }
  if (last < decoded.length) runs.push({ text: decoded.slice(last) });
  return runs.length > 0 ? runs : [{ text: decoded }];
};

const normalizeTargetKey = (value: string): string =>
  value.trim().replace(/^\/+/, "").replace(/\/+$/, "");

const findAnnotation = (
  map: Readonly<Record<string, ActorAnnotation>>,
  candidates: ReadonlyArray<string>,
): ActorAnnotation | undefined => {
  for (const key of candidates) {
    if (key !== "" && map[key] !== undefined) return map[key];
  }
  for (const [k, ann] of Object.entries(map)) {
    const norm = normalizeTargetKey(k);
    if (norm !== "" && candidates.some((c) => normalizeTargetKey(c) === norm)) return ann;
  }
  return undefined;
};

const isFocalTarget = (
  focalNodes: ReadonlyArray<string>,
  candidates: ReadonlyArray<string>,
): boolean =>
  focalNodes.some((target) => {
    const norm = normalizeTargetKey(target);
    return candidates.some((c) => c === target || (norm !== "" && normalizeTargetKey(c) === norm));
  });

/**
 * Turns Mermaid v13's `treeView` parser model plus `%% @arc` annotations and `treeView` config
 * into a curated `TreeModel`. Fails with `CuratedRenderUnsupportedError` when empty or over
 * `MAX_CURATED_TREE_NODES`.
 */
export const normalizeTreeViewModel = (
  rawModel: unknown,
  annotations: ArcAnnotations,
  options: NormalizeTreeViewOptions = {},
): Effect.Effect<TreeModel, CuratedRenderUnsupportedError> =>
  Effect.gen(function* () {
    if (rawModel === null || typeof rawModel !== "object") {
      return yield* unsupported("Mermaid did not return a treeView model");
    }
    const raw = rawModel as RawTreeViewModel;
    const rawRoots = Array.isArray(raw.roots) ? (raw.roots as ReadonlyArray<RawTreeNode>) : [];
    const rawNodes = Array.isArray(raw.nodes) ? (raw.nodes as ReadonlyArray<RawTreeNode>) : [];

    if (rawNodes.length === 0 || rawRoots.length === 0) {
      return yield* unsupported("treeView has no nodes");
    }
    if (rawNodes.length > MAX_CURATED_TREE_NODES) {
      return yield* unsupported(
        `treeView has ${rawNodes.length} nodes (${MAX_CURATED_TREE_NODES} at most); split it`,
      );
    }

    const config: MermaidTreeViewConfig = options.config ?? {};
    const showIcons = config.showIcons === true;
    const warnings: Array<string> = [];
    const unknownIcons = new Set<string>();

    const resolveIconObj = (
      name: string,
      directory: boolean,
      explicitIcon: string | undefined,
    ): TreeResolvedIcon | undefined => {
      const qualified = resolveRawIconName(name, directory, explicitIcon, config);
      if (qualified === undefined) return undefined;
      const resolved = resolveTreeIcon(qualified);
      if (resolved.glyph === "unknown") unknownIcons.add(qualified);
      return resolved;
    };

    const usedIds = new Set<string>();
    const uniqueId = (base: string): string => {
      if (!usedIds.has(base)) {
        usedIds.add(base);
        return base;
      }
      let n = 2;
      while (usedIds.has(`${base}@${n}`)) n += 1;
      const id = `${base}@${n}`;
      usedIds.add(id);
      return id;
    };

    // If the user explicitly wrote `"/"` as the sole top-level directory, Mermaid stripped the
    // trailing `/` leaving `name === ""`. Hoist it into the root `/` row so we don't draw a blank row.
    const explicitSlashRoot =
      rawRoots.length === 1 &&
      rawRoots[0]?.name === "" &&
      rawRoots[0]?.directory === true
        ? rawRoots[0]
        : undefined;

    const topChildren: ReadonlyArray<RawTreeNode> =
      explicitSlashRoot !== undefined
        ? (Array.isArray(explicitSlashRoot.children) ? (explicitSlashRoot.children as ReadonlyArray<RawTreeNode>) : [])
        : rawRoots;

    interface MutableRow {
      readonly id: string;
      readonly path: string;
      readonly label: string;
      readonly svgLabel: string;
      readonly runs?: ReadonlyArray<TreeTextRun> | undefined;
      readonly directory: boolean;
      readonly synthetic: boolean;
      readonly depth: number;
      readonly parentIndex: number;
      readonly childIndices: Array<number>;
      readonly icon?: TreeResolvedIcon | undefined;
      readonly highlighted: boolean;
      readonly tag?: string | undefined;
      readonly description?: string | undefined;
      readonly cssClass?: string | undefined;
    }

    const rows: Array<MutableRow> = [];

    const buildRootRow = (): MutableRow => {
      const explicitIcon = typeof explicitSlashRoot?.icon === "string" ? explicitSlashRoot.icon : undefined;
      const icon = resolveIconObj("/", true, explicitIcon);
      const rawCss = typeof explicitSlashRoot?.cssClass === "string" ? explicitSlashRoot.cssClass : undefined;
      const rawDesc = typeof explicitSlashRoot?.description === "string" ? decodeEntities(explicitSlashRoot.description) : undefined;
      const nodeAnn = findAnnotation(annotations.nodes, ["root", "/"]);
      const highlighted =
        rawCss === "highlight" ||
        nodeAnn?.role === "focal" ||
        isFocalTarget(annotations.focalNodes, ["root", "/"]);
      const description = rawDesc ?? nodeAnn?.sublabel;
      return {
        id: uniqueId("root"),
        path: "",
        label: "/",
        svgLabel: "/",
        directory: true,
        synthetic: explicitSlashRoot === undefined,
        depth: 0,
        parentIndex: -1,
        childIndices: [],
        ...(icon !== undefined ? { icon } : {}),
        highlighted,
        ...(nodeAnn?.tag !== undefined ? { tag: nodeAnn.tag } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(rawCss !== undefined && rawCss !== "highlight" ? { cssClass: rawCss } : {}),
      };
    };

    rows.push(buildRootRow());

    const visit = (rawNode: RawTreeNode, parentIndex: number, parentPath: string, depth: number): void => {
      const rawName = typeof rawNode.name === "string" ? rawNode.name : "";
      const directory = rawNode.directory === true;
      const isMarkdown = rawNode.markdown === true;

      let label: string;
      let runs: ReadonlyArray<TreeTextRun> | undefined;
      if (isMarkdown) {
        runs = parseMarkdownRuns(rawName);
        label = runs.map((r) => r.text).join("");
      } else {
        label = decodeEntities(rawName);
      }
      if (label === "" && directory) label = "/";

      const path = parentPath === "" ? label : `${parentPath}/${label}`;
      const rawAstId = typeof rawNode.astId === "string" && rawNode.astId !== "" ? rawNode.astId : `node:${path}`;
      const id = uniqueId(rawAstId);

      const candidates = [id, rawAstId, path, label];
      const nodeAnn = findAnnotation(annotations.nodes, candidates);
      const rawCss = typeof rawNode.cssClass === "string" ? rawNode.cssClass : undefined;
      const highlighted =
        rawCss === "highlight" ||
        nodeAnn?.role === "focal" ||
        isFocalTarget(annotations.focalNodes, candidates);

      const rawDesc = typeof rawNode.description === "string" && rawNode.description.trim() !== ""
        ? decodeEntities(rawNode.description)
        : undefined;
      const description = rawDesc ?? nodeAnn?.sublabel;

      const explicitIcon = typeof rawNode.icon === "string" ? rawNode.icon : undefined;
      const liftedEmoji =
        explicitIcon === undefined && runs === undefined ? extractLeadingEmojiIcon(label) : undefined;
      const icon = liftedEmoji !== undefined ? liftedEmoji.icon : resolveIconObj(label, directory, explicitIcon);
      const svgLabel = liftedEmoji !== undefined ? liftedEmoji.rest : label;

      const rowIndex = rows.length;
      rows[parentIndex]!.childIndices.push(rowIndex);
      rows.push({
        id,
        path,
        label,
        svgLabel,
        ...(runs !== undefined ? { runs } : {}),
        directory,
        synthetic: false,
        depth,
        parentIndex,
        childIndices: [],
        ...(icon !== undefined ? { icon } : {}),
        highlighted,
        ...(nodeAnn?.tag !== undefined ? { tag: nodeAnn.tag } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(rawCss !== undefined && rawCss !== "highlight" ? { cssClass: rawCss } : {}),
      });

      const children = Array.isArray(rawNode.children) ? (rawNode.children as ReadonlyArray<RawTreeNode>) : [];
      for (const child of children) {
        visit(child, rowIndex, path, depth + 1);
      }
    };

    for (const rootChild of topChildren) {
      visit(rootChild, 0, "", 1);
    }

    if (unknownIcons.size > 0) {
      warnings.push(
        `Icons not built in: ${[...unknownIcons].join(", ")}; drew a placeholder glyph.`,
      );
    }

    const mermaidTitle = typeof raw.title === "string" && raw.title.trim() !== "" ? decodeEntities(raw.title.trim()) : undefined;
    const accTitle = typeof raw.accTitle === "string" && raw.accTitle.trim() !== "" ? decodeEntities(raw.accTitle.trim()) : undefined;
    const accDescr = typeof raw.accDescr === "string" && raw.accDescr.trim() !== "" ? decodeEntities(raw.accDescr.trim()) : undefined;

    const title = options.title ?? annotations.title ?? mermaidTitle ?? accTitle ?? "Tree view";
    const eyebrow = options.eyebrow ?? annotations.eyebrow ?? "Tree view · Arc Diagram";
    const description =
      accDescr ??
      `Tree view with ${rows.length - 1} ${rows.length - 1 === 1 ? "entry" : "entries"}.`;

    return {
      title,
      eyebrow,
      description,
      showIcons,
      rows,
      warnings,
    };
  });
