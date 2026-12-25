// Runs inside the arc-diagram folder (piped to node on stdin), so its own packages resolve.
// Draws one chart and reports what a film needs to light it up part by part: the SVG with
// every part marked data-n (a node) or data-e (an edge), each part's box, and each edge's ends.
//   node --input-type=module - <file.mmd> <theme> <mode>  < chart-probe.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const at = (p) => pathToFileURL(join(process.cwd(), p)).href;
const { Effect } = await import("effect");
const { Resvg } = await import("@resvg/resvg-js");
const { renderDiagram, prepareMermaid } = await import(at("src/index.ts"));
const { normalizeFlowchartModel } = await import(at("src/diagrams/flowchart/normalize.ts"));
const { normalizeStateModel } = await import(at("src/diagrams/state/normalize.ts"));
const { normalizeClassModel } = await import(at("src/diagrams/class/normalize.ts"));
const { normalizeErModel } = await import(at("src/diagrams/er/normalize.ts"));
const { normalizeSequenceModel } = await import(at("src/diagrams/sequence/normalize.ts"));

const [file, theme, mode] = process.argv.slice(2);
const source = readFileSync(file, "utf8");
const art = await Effect.runPromise(renderDiagram(source, { theme, mode, fonts: "system", legend: false, engine: "curated", formats: ["svg"] }));
const kind = art.engine.replace("curated-", "");
const normalize = { flowchart: normalizeFlowchartModel, state: normalizeStateModel, class: normalizeClassModel, er: normalizeErModel, sequence: normalizeSequenceModel }[kind];
if (!normalize) { console.error(`${file}: a ${art.diagramType} can't be animated: ${art.fallbackReason}`); process.exit(3); }
const prep = await Effect.runPromise(prepareMermaid(source));
const model = await Effect.runPromise(normalize(prep.model, prep.annotations, { forced: true }));

const messages = (list) => list.flatMap((s) => s.kind === "message" ? [s] : s.sections ? s.sections.flatMap((x) => messages(x.statements)) : []);
const edges = kind === "er" ? model.relationships.map((r) => ({ i: r.index, from: r.from.entity, to: r.to.entity }))
  : (kind === "sequence" ? messages(model.statements) : model.edges).map((e) => ({ i: e.index, from: e.from, to: e.to }));

let svg = art.svg.replace(/<rect class="arc-bg"[^>]*><\/rect>/, "").replace(/<metadata[\s\S]*?<\/metadata>/, "")
  .replace(/ data-(?:node-id|entity-id|actor-id|cluster-id|cluster-title)="([^"]*)"/g, '$& data-n="$1"')
  .replace(/ data-(?:edge-index|edge-label|relationship-index|relationship-label|message-index)="(\d+)"/g, '$& data-e="$1"')
  .replace(/ data-edge-end="(\d+)-[^"]*"/g, '$& data-e="$1"');
// A message's arrow carries no index of its own; arrows and labels are drawn in the same order.
if (kind === "sequence") { const order = [...svg.matchAll(/data-message-index="(\d+)"/g)].map((m) => m[1]); let k = 0;
  svg = svg.replace(/<(line|path) class="arc-msg-(focal|link|call)"/g, (m) => `${m} data-e="${order[k++]}"`); }

/** Every element that carries `attr`, whole, with its children. */
const elements = (attr) => [...svg.matchAll(new RegExp(`<(\\w+)(?=[^>]* ${attr}="([^"]*)")[^>]*>`, "g"))].map((m) => {
  const tag = m[1]; let depth = 0; const re = new RegExp(`<${tag}\\b|</${tag}>`, "g"); re.lastIndex = m.index;
  for (let t; (t = re.exec(svg)); ) { depth += t[0][1] === "/" ? -1 : 1; if (depth === 0) return { id: m[2], xml: svg.slice(m.index, re.lastIndex) }; }
  throw new Error(`unclosed <${tag}> in ${file}`);
});
const viewBox = svg.match(/viewBox="([^"]*)"/)[1];
const boxes = (attr) => { const by = {};
  for (const e of elements(attr)) by[e.id] = (by[e.id] ?? "") + e.xml;
  return Object.fromEntries(Object.entries(by).map(([id, xml]) => {
    const shape = xml.replace(/<text[\s\S]*?<\/text>/g, "").replace(/ marker-(start|end)="[^"]*"/g, "");
    const b = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${shape}</svg>`, { font: { loadSystemFonts: false } }).getBBox();
    return [id, b && { x: b.x, y: b.y, w: b.width, h: b.height, rx: Number(shape.match(/<rect[^>]* rx="([\d.]+)"/)?.[1] ?? 8) }];
  }).filter(([, b]) => b)); };
const [, , w, h] = viewBox.split(/\s+/).map(Number);
const tk = art.theme.tokens;
// Which group (a subgraph, a composite state) each node or group is in.
const groups = Object.fromEntries([...(model.clusters ?? []).map((c) => [c.id, c.parent]), ...(model.clusters ? model.nodes.map((n) => [n.id, n.cluster]) : [])].filter(([, g]) => g));
const out = { kind, type: art.diagramType, groups, w, h, svg, nodes: boxes("data-n"), arrows: boxes("data-e"), edges, warnings: art.warnings, mode: art.theme.mode,
  marks: [...svg.matchAll(/data-node-id="([^"]*)"[^>]*data-node-shape="(start|end|note)"/g)].map((m) => ({ id: m[1], shape: m[2] })),
  colors: { paper: tk.paper, ink: tk.ink, muted: tk.muted, accent: tk.accent, rule: tk.ruleSolid, card: tk.backendFill } };
process.stdout.write(JSON.stringify(out));
