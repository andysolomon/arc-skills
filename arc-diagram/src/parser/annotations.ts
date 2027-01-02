import type { ActorRole, ModeOption } from "../themes.ts";

export interface ActorAnnotation {
  readonly id: string;
  readonly role?: ActorRole | undefined;
  readonly tag?: string | undefined;
  readonly sublabel?: string | undefined;
  /** `size="240 lines"`: how much there is of a layer in an exploded stack. */
  readonly size?: string | undefined;
  /** `kind=schema`: what a layer of an exploded stack holds, which picks the picture on its plate. */
  readonly kind?: string | undefined;
}

export interface BoxBoundsOverride {
  readonly index: number;
  readonly x?: number | undefined;
  readonly y?: number | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

export interface ArcAnnotations {
  readonly title?: string | undefined;
  readonly eyebrow?: string | undefined;
  /** As written, in lower case. It may name a theme that isn't there. */
  readonly theme?: string | undefined;
  readonly mode?: ModeOption | undefined;
  readonly dots?: boolean | undefined;
  readonly legend?: boolean | undefined;
  /** `%% @arc legend "Dotted link"="Async"`: the source's own names for legend items. */
  readonly legendNames: Readonly<Record<string, string>>;
  /** Flowchart `%% @arc view: exploded`: its nodes as plates of a stack, pulled apart. */
  readonly view?: "exploded" | undefined;
  /** Flowchart `%% @arc compare: before->after`: the two subgraphs to set side by side. */
  readonly compare?: FocalEdgeAnnotation | undefined;
  /** Flowchart `%% @arc match: S3=R2`: nodes that stand for each other in a comparison. */
  readonly matches: ReadonlyArray<FocalEdgeAnnotation>;
  /** The `legend`, `view`, `compare` and `match` comments that aren't written that way, to warn about. */
  readonly unread: ReadonlyArray<string>;
  /** Gantt `%% @arc today: YYYY-MM-DD` deterministic today marker date. */
  readonly today?: string | undefined;
  readonly actors: Readonly<Record<string, ActorAnnotation>>;
  readonly boxes: Readonly<Record<number, BoxBoundsOverride>>;
  readonly focalMessages: ReadonlySet<number>;
  readonly linkMessages: ReadonlySet<number>;
  /** Flowchart `%% @arc node <id> role=.. tag=.. sub=..` hints, by node id. */
  readonly nodes: Readonly<Record<string, ActorAnnotation>>;
  /** Flowchart `%% @arc focal-node: A, B`, in the order written. */
  readonly focalNodes: ReadonlyArray<string>;
  /** Flowchart `%% @arc focal-edge: A->B, C->D`, in the order written. */
  readonly focalEdges: ReadonlyArray<FocalEdgeAnnotation>;
  /** State diagram `%% @arc band above "Title": A, B`, in the order written. */
  readonly bands: ReadonlyArray<BandAnnotation>;
  /** The `band` comments that aren't written that way, to warn about. */
  readonly unreadBands: ReadonlyArray<string>;
}

export interface BandAnnotation {
  readonly side: "above" | "below";
  readonly title: string;
  readonly states: ReadonlyArray<string>;
}

export interface FocalEdgeAnnotation {
  readonly from: string;
  readonly to: string;
}

const VALID_ROLES: ReadonlySet<string> = new Set([
  "focal",
  "backend",
  "store",
  "external",
  "input",
  "optional",
  "security",
]);

const parseBoolean = (value: string): boolean | undefined => {
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "yes" || normalized === "1" || normalized === "on") {
    return true;
  }
  if (normalized === "false" || normalized === "no" || normalized === "0" || normalized === "off") {
    return false;
  }
  return undefined;
};

const parseIndexList = (raw: string): ReadonlyArray<number> =>
  raw
    .split(/[,\s]+/)
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((num) => Number.isFinite(num) && num >= 1);

/** A key in quotes, as in the JSON path `["a b"].c`. It may hold spaces and commas. */
const QUOTED_KEY = String.raw`\["(?:[^"\\]|\\.)*"\]`;
const ID_LIST = new RegExp(String.raw`(?:${QUOTED_KEY}|(?!${QUOTED_KEY})[^,\s])+`, "g");
const NODE_HINT = new RegExp(String.raw`^node\s+((?:${QUOTED_KEY}|(?!${QUOTED_KEY})\S)+)\s+(.+)$`, "i");

const parseIdList = (raw: string): ReadonlyArray<string> => raw.match(ID_LIST) ?? [];

/** `A->B, C-->D` → pairs; any run of dashes and dots before `>` separates the ids, which may hold dashes themselves. */
const parseEdgeList = (raw: string): ReadonlyArray<FocalEdgeAnnotation> =>
  raw
    .split(",")
    .map((part) => /^\s*([^\s>]+?)\s*[-.=]+>\s*([^\s>]+)\s*$/.exec(part))
    .flatMap((m) =>
      m !== null && m[1] !== undefined && m[2] !== undefined ? [{ from: m[1], to: m[2] }] : [],
    );

/** `A=B, C = D` → pairs. */
const parseMatches = (raw: string): ReadonlyArray<FocalEdgeAnnotation> | undefined => {
  const pairs = raw.split(",").map((part) => /^\s*([^\s=]+)\s*=\s*([^\s=]+)\s*$/.exec(part));
  return pairs.every((m) => m !== null) ? pairs.map((m) => ({ from: m[1]!, to: m[2]! })) : undefined;
};

const LEGEND_NAMES = /"([^"]+)"\s*=\s*"([^"]*)"/g;

const parseHint = (
  id: string,
  rest: string,
  existing: ActorAnnotation | undefined,
): ActorAnnotation => {
  const kv = parseKeyValues(rest);
  const rawRole = kv["role"]?.toLowerCase();
  const role = rawRole !== undefined && VALID_ROLES.has(rawRole) ? (rawRole as ActorRole) : undefined;
  const size = kv["size"] ?? existing?.size;
  const kind = kv["kind"] ?? existing?.kind;
  return {
    id,
    role: role ?? existing?.role,
    tag: kv["tag"] ?? existing?.tag,
    sublabel: kv["sub"] ?? kv["sublabel"] ?? existing?.sublabel,
    ...(size !== undefined ? { size } : {}),
    ...(kind !== undefined ? { kind } : {}),
  };
};

const parseKeyValues = (input: string): Record<string, string> => {
  const result: Record<string, string> = {};
  const pattern = /([a-zA-Z0-9_-]+)=(?:"([^"]*)"|'([^']*)'|(\S+))/g;
  for (const match of input.matchAll(pattern)) {
    const key = match[1];
    const value = match[2] ?? match[3] ?? match[4];
    if (key !== undefined && value !== undefined) {
      result[key.toLowerCase()] = value;
    }
  }
  return result;
};

/**
 * Extracts optional `%% @arc ...` annotations embedded as standard Mermaid comments.
 * Standard Mermaid renderers ignore these comments, preserving 100% fallback compatibility.
 */
export const extractArcAnnotations = (source: string): ArcAnnotations => {
  let title: string | undefined;
  let eyebrow: string | undefined;
  let theme: string | undefined;
  let mode: ModeOption | undefined;
  let dots: boolean | undefined;
  let legend: boolean | undefined;
  let today: string | undefined;
  const actors: Record<string, ActorAnnotation> = {};
  const boxes: Record<number, BoxBoundsOverride> = {};
  const focalMessages = new Set<number>();
  const linkMessages = new Set<number>();
  const nodes: Record<string, ActorAnnotation> = {};
  const focalNodes: Array<string> = [];
  const focalEdges: Array<FocalEdgeAnnotation> = [];
  const bands: Array<BandAnnotation> = [];
  const unreadBands: Array<string> = [];
  const legendNames: Record<string, string> = {};
  let view: "exploded" | undefined;
  let compare: FocalEdgeAnnotation | undefined;
  const matches: Array<FocalEdgeAnnotation> = [];
  const unread: Array<string> = [];

  for (const rawLine of source.split(/\r?\n/)) {
    const match = /^\s*%%\s*@arc\s+(.+)$/i.exec(rawLine);
    if (match === null) continue;
    const body = match[1]?.trim();
    if (body === undefined || body === "") continue;

    if (/^bands?(?![a-z0-9])/i.test(body)) {
      const [, side, inDoubles, inSingles, list] = /^band\s+(above|below)\s+(?:"([^"]+)"|'([^']+)')\s*:\s*(.+)$/i.exec(body) ?? [];
      const title = (inDoubles ?? inSingles ?? "").trim();
      const states = [...new Set(parseIdList(list ?? ""))];
      if (title === "" || states.length === 0) unreadBands.push(body);
      else bands.push({ side: side!.toLowerCase() === "above" ? "above" : "below", title, states });
      continue;
    }

    const legendBody = /^legend\s+(.+)$/i.exec(body)?.[1];
    if (legendBody !== undefined && !legendBody.startsWith(":")) {
      if (legendBody.replace(LEGEND_NAMES, "").replace(/[\s,]+/g, "") !== "") unread.push(body);
      else for (const [, from, to] of legendBody.matchAll(LEGEND_NAMES)) legendNames[from!] = to!;
      continue;
    }

    const colonMatch = /^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/.exec(body);
    if (colonMatch !== null) {
      const directive = colonMatch[1]?.toLowerCase() ?? "";
      const value = colonMatch[2]?.trim() ?? "";

      switch (directive) {
        case "title":
          title = value;
          break;
        case "eyebrow":
        case "subtitle":
          eyebrow = value;
          break;
        case "theme":
          theme = value.toLowerCase();
          break;
        case "mode": {
          const lower = value.toLowerCase();
          if (lower === "light" || lower === "dark" || lower === "auto" || lower === "both") {
            mode = lower;
          }
          break;
        }
        case "dots":
          dots = parseBoolean(value);
          break;
        case "legend":
          legend = parseBoolean(value);
          break;
        case "view":
          if (value.toLowerCase() === "exploded") view = "exploded";
          else unread.push(body);
          break;
        case "compare": {
          const [sides, ...more] = parseEdgeList(value);
          if (sides === undefined || more.length > 0) unread.push(body);
          else compare = sides;
          break;
        }
        case "match": {
          const pairs = parseMatches(value);
          if (pairs === undefined) unread.push(body);
          else matches.push(...pairs);
          break;
        }
        case "today":
          today = value;
          break;
        case "focal-message":
        case "focal-messages":
          for (const idx of parseIndexList(value)) {
            focalMessages.add(idx);
          }
          break;
        case "link-message":
        case "link-messages":
          for (const idx of parseIndexList(value)) {
            linkMessages.add(idx);
          }
          break;
        case "focal-node":
        case "focal-nodes":
          for (const id of parseIdList(value)) {
            if (!focalNodes.includes(id)) focalNodes.push(id);
          }
          break;
        case "focal-edge":
        case "focal-edges":
          for (const edge of parseEdgeList(value)) {
            if (!focalEdges.some((e) => e.from === edge.from && e.to === edge.to)) {
              focalEdges.push(edge);
            }
          }
          break;
      }
      continue;
    }

    const actorMatch = /^actor\s+([^\s]+)\s+(.+)$/i.exec(body);
    if (actorMatch !== null) {
      const id = actorMatch[1];
      const rest = actorMatch[2];
      if (id === undefined || rest === undefined) continue;
      actors[id] = parseHint(id, rest, actors[id]);
      continue;
    }

    const nodeMatch = NODE_HINT.exec(body);
    if (nodeMatch !== null) {
      const id = nodeMatch[1];
      const rest = nodeMatch[2];
      if (id === undefined || rest === undefined) continue;
      nodes[id] = parseHint(id, rest, nodes[id]);
      continue;
    }

    const boxMatch = /^box\s+(\d+)\s+(.+)$/i.exec(body);
    if (boxMatch !== null) {
      const index = Number.parseInt(boxMatch[1] ?? "", 10);
      const rest = boxMatch[2];
      if (!Number.isInteger(index) || index < 0 || rest === undefined) continue;
      const kv = parseKeyValues(rest);
      const parseNum = (raw: string | undefined): number | undefined => {
        if (raw === undefined) return undefined;
        const n = Number(raw);
        return Number.isFinite(n) ? n : undefined;
      };
      const existing = boxes[index];
      const x = parseNum(kv["x"]) ?? existing?.x;
      const y = parseNum(kv["y"]) ?? existing?.y;
      const width = parseNum(kv["w"] ?? kv["width"]) ?? existing?.width;
      const height = parseNum(kv["h"] ?? kv["height"]) ?? existing?.height;
      boxes[index] = {
        index,
        ...(x !== undefined ? { x } : {}),
        ...(y !== undefined ? { y } : {}),
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
      };
    }
  }

  return {
    title,
    eyebrow,
    theme,
    mode,
    dots,
    legend,
    legendNames,
    view,
    compare,
    matches,
    unread,
    today,
    actors,
    boxes,
    focalMessages,
    linkMessages,
    nodes,
    focalNodes,
    focalEdges,
    bands,
    unreadBands,
  };
};
