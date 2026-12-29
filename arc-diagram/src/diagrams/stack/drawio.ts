import { solidOver } from "../../contrast.ts";
import type { ResolvedTheme } from "../../themes.ts";
import { escapeXml, MONO, mxFile, mxPoint, num, SANS } from "../shared/drawio.ts";
import type { Rect } from "../flowchart/layout.ts";
import { NAME, solidBox, SUB, TAG, type Solid, type StackLayout } from "./layout.ts";
import type { StackModel } from "./model.ts";
import { isAccented, motifPaths, partLook, solidPaint, type PathAttrs, type SolidLook } from "./view.ts";

/** draw.io's `isoAngle`, in hundredths of a right angle, that makes its cube as deep as our plates. */
const ISO_ANGLE = num((Math.atan(0.25) * 200) / Math.PI);

/**
 * Each plate and part is one of draw.io's isometric cubes, and a layer's text is a shape of its own.
 * A plate's picture is one image over its top, since draw.io has no shape for a block that isn't square.
 */
export const buildStackMxFile = (model: StackModel, layout: StackLayout, theme: ResolvedTheme): string => {
  const t = theme.tokens;
  const place = (b: Rect): string => `<mxGeometry x="${num(b.x)}" y="${num(b.y)}" width="${num(b.width)}" height="${num(b.height)}" as="geometry"/>`;
  const cube = (id: string, s: Solid, look: SolidLook, width: number, link?: string): string => {
    const p = solidPaint(theme, look);
    const style = `shape=isoCube2;isoAngle=${ISO_ANGLE};html=1;fillColor=${p.top};strokeColor=${p.stroke};strokeWidth=${width};${p.dash !== undefined ? `dashed=1;dashPattern=${p.dash.replace(",", " ")};` : ""}`;
    const cell = (attrs: string): string => `<mxCell ${attrs}style="${style}" vertex="1" parent="1">${place(solidBox(s))}</mxCell>`;
    return link === undefined ? cell(`id="${id}" value="" `) : `<UserObject label="" link="${escapeXml(link)}" id="${id}">${cell("")}</UserObject>`;
  };
  const picture = (id: string, plate: Solid, paths: ReadonlyArray<PathAttrs>): string => {
    const top: Rect = { x: plate.center.x - plate.half, y: plate.center.y - plate.half / 2, width: 2 * plate.half, height: plate.half };
    const drawn = paths.map((p) => `<path ${Object.entries(p).filter(([name]) => name !== "class").map(([name, value]) => `${name}="${escapeXml(value)}"`).join(" ")}/>`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[top.x, top.y, top.width, top.height].map(num).join(" ")}">${drawn.join("")}</svg>`;
    // draw.io separates styles with a semicolon, so its data URIs leave out ";base64"
    return `<mxCell id="${id}" value="" style="shape=image;html=1;imageAspect=0;image=data:image/svg+xml,${btoa(svg)};" vertex="1" parent="1">${place(top)}</mxCell>`;
  };
  const line = (id: string, style: string, ends: string, points: string): string =>
    `<mxCell id="${id}" style="endArrow=none;html=1;strokeWidth=0.9;${style}" edge="1" parent="1"${ends}><mxGeometry relative="1" as="geometry">${points}</mxGeometry></mxCell>`;
  const faint = solidOver(t.muted, t.paper);

  return mxFile({
    title: model.title,
    id: "arc-stack-1",
    width: layout.width,
    height: layout.height,
    background: t.paper,
    cells: [
      ...layout.links.flatMap((l) =>
        l.guides.map(([a, b], side) => line(`guide-${l.index}-${side}`, `strokeColor=${faint};dashed=1;dashPattern=4 4;`, "", mxPoint(a, "sourcePoint") + mxPoint(b, "targetPoint"))),
      ),
      ...layout.layers
        .map((l, i) => ({ ...l, i }))
        .reverse()
        .flatMap(({ layer, solid, parts, leader, text, i }) => {
          const accented = isAccented(layer.role);
          return [
            cube(`layer-${i}`, solid, layer.role, 1.4, layer.link),
            ...(layer.motif !== undefined ? [picture(`picture-${i}`, solid, motifPaths(layer.motif, solid, layer.role === "focal", theme))] : []),
            ...parts.map((p, k) => cube(`part-${i}-${k}`, p.solid, partLook(layer, p.part.focal), 1)),
            line(`leader-${i}`, `strokeColor=${accented ? t.accent : faint};`, "", mxPoint(leader.from, "sourcePoint") + mxPoint(leader.to, "targetPoint")),
            ...text.map((row, k) => {
              const [font, size, color] =
                row.kind === "name" ? [SANS, NAME.size, t.ink]
                : row.kind === "tag" ? [MONO, TAG.size, accented ? t.accent : t.soft]
                : [MONO, SUB.size, row.kind === "part" ? t.soft : t.muted];
              const style = `text;html=1;align=left;verticalAlign=middle;spacing=0;fontFamily=${font};fontSize=${size};fontColor=${color};${row.kind === "name" ? "fontStyle=1;" : ""}`;
              return `<mxCell id="text-${i}-${k}" value="${escapeXml(escapeXml(row.text))}" style="${style}" vertex="1" parent="1">${place(row.box)}</mxCell>`;
            }),
          ];
        }),
    ],
  });
};
