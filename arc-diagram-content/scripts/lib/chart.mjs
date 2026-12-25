// A chart as a film uses it, from the SVG and the parts.json arc-diagram writes for it.
/**
 * Boxes of the nodes and lines, which group each node is in, the start, end and note marks, and
 * the selector of each part. Nothing here knows a diagram type: arc-diagram says what the parts are.
 */
export function readChart(svg, p) {
  const box = (part) => ({ x: part.box.x, y: part.box.y, w: part.box.width, h: part.box.height, ...(part.radius === undefined ? {} : { rx: part.radius }) });
  return {
    layout: p.layout, w: p.width, h: p.height, colors: p.colors,
    // The paper is the page's own, and the source in the metadata isn't needed twice.
    svg: svg.replace(/<rect class="arc-bg"[^>]*><\/rect>/, "").replace(/<metadata[\s\S]*?<\/metadata>/, ""),
    nodes: Object.fromEntries(p.nodes.map((n) => [n.id, box(n)])),
    arrows: Object.fromEntries(p.edges.map((e) => [e.index, box(e)])),
    edges: p.edges.map((e) => ({ i: e.index, from: e.from, to: e.to })),
    groups: Object.fromEntries(p.nodes.filter((n) => n.parent).map((n) => [n.id, n.parent])),
    marks: p.nodes.filter((n) => ["start", "end", "note"].includes(n.kind)).map((n) => ({ id: n.id, shape: n.kind })),
    parts: [...p.nodes.map((n) => ["n", n.id, n.selector]), ...p.edges.map((e) => ["e", e.index, e.selector])],
  };
}
