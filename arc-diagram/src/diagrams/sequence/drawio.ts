import { solidOver as solid } from "../../contrast.ts";
import { actorTreatment, rgba, type ResolvedTheme } from "../../themes.ts";
import { escapeXml, midpoint, MONO, mxFile, mxPoint, num, SANS, type Point } from "../shared/drawio.ts";
import type { PositionedMessage, SequenceLayout } from "./layout.ts";
import type { ArrowHead, SequenceDiagramModel } from "./model.ts";
import {
  ACTIVATION_ALPHA,
  blendedFragmentSurface,
  boxAlpha,
  fragmentAlpha,
  guardMask,
  strokeColorForMessage,
} from "./view.ts";

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const ARROWS: Record<ArrowHead, readonly [arrow: string, fill: 0 | 1]> = {
  filled: ["block", 1],
  open: ["open", 0],
  cross: ["cross", 0],
  none: ["none", 0],
};

/** A corner of radius `r`. Without absoluteArcSize, draw.io grows corners with the shape. */
const corner = (r: number): string => `rounded=1;absoluteArcSize=1;arcSize=${2 * r};`;

const font = (size: number, face: string, color: string): string =>
  `fontSize=${size};fontFamily=${face};fontColor=${color};`;

const route = (msg: PositionedMessage): ReadonlyArray<Point> => {
  if (!msg.isSelf) return [{ x: msg.x1, y: msg.y }, { x: msg.x2, y: msg.y }];
  const right = msg.x1 + msg.selfLoopWidth;
  const bottom = msg.y + msg.selfLoopHeight;
  return [{ x: msg.x1, y: msg.y }, { x: right, y: msg.y }, { x: right, y: bottom }, { x: msg.x2, y: bottom }];
};

/**
 * Generates an editable draw.io `<mxfile>` of a laid-out sequence diagram, stacked and colored as
 * the SVG view draws it. Everything keeps its place on the page; an actor's tag moves with its box.
 */
export const buildSequenceMxFile = (
  model: SequenceDiagramModel,
  layout: SequenceLayout,
  theme: ResolvedTheme,
): string => {
  const t = theme.tokens;
  const onPaper = (color: string): string => solid(color, t.paper);
  const ink = (alpha: number): string => onPaper(rgba(t.inkRgb, alpha));
  const muted = onPaper(t.muted);
  const fragmentSurface = onPaper(blendedFragmentSurface(theme));
  const cells: Array<string> = [];

  const shape = (id: string, html: string, style: string, r: Rect, parent = "1") =>
    cells.push(
      `<mxCell id="${id}" value="${escapeXml(html)}" style="${style}html=1;spacing=0;" vertex="1" parent="${parent}">` +
        `<mxGeometry x="${num(r.x)}" y="${num(r.y)}" width="${num(r.width)}" height="${num(r.height)}" as="geometry"/>` +
        `</mxCell>`,
    );
  const line = (id: string, html: string, style: string, points: ReadonlyArray<Point>, label?: Point) => {
    const mid = midpoint(points);
    cells.push(
      `<mxCell id="${id}" value="${escapeXml(html)}" style="${style}html=1;" edge="1" parent="1">` +
        `<mxGeometry relative="1" as="geometry">` +
        mxPoint(points[0]!, "sourcePoint") +
        mxPoint(points[points.length - 1]!, "targetPoint") +
        (points.length > 2 ? `<Array as="points">${points.slice(1, -1).map((p) => mxPoint(p)).join("")}</Array>` : "") +
        (label !== undefined ? mxPoint({ x: label.x - mid.x, y: label.y - mid.y }, "offset") : "") +
        `</mxGeometry></mxCell>`,
    );
  };

  for (const [i, box] of layout.boxes.entries()) {
    const fill = ink(boxAlpha(theme));
    const style =
      `${corner(8)}align=left;verticalAlign=top;spacingLeft=12;spacingTop=8;` +
      `fillColor=${fill};strokeColor=${ink(0.16)};${font(8, MONO, solid(t.soft, fill))}`;
    shape(`b-${i}`, escapeXml(box.label.toUpperCase()), style, box);
  }

  for (const a of layout.actors) {
    line(`l-${escapeXml(a.actor.id)}`, "", `endArrow=none;dashed=1;dashPattern=3 3;strokeColor=${ink(0.22)};strokeWidth=1;`, [
      { x: a.cx, y: layout.lifelineTopY },
      { x: a.cx, y: layout.lifelineBottomY },
    ]);
  }

  // Fragments and activation bars lie over lifelines and box edges, so their fills stay see-through.
  for (const [i, frag] of layout.fragments.entries()) {
    const stroke = ink(0.22);
    shape(`f-${i}`, "", `${corner(4)}fillColor=${ink(1)};fillOpacity=${num(fragmentAlpha(theme) * 100)};strokeColor=${stroke};`, frag);
    shape(
      `f-${i}-tab`,
      escapeXml(frag.operatorLabel),
      `${corner(2)}align=center;verticalAlign=middle;fillColor=${t.paper};strokeColor=${stroke};${font(8, MONO, muted)}`,
      { x: frag.x, y: frag.y, width: frag.tabWidth, height: 16 },
    );
    for (const [s, div] of frag.dividers.entries()) {
      line(`f-${i}-divider-${s}`, "", `endArrow=none;dashed=1;dashPattern=4 3;strokeColor=${ink(0.2)};strokeWidth=1;`, [
        { x: frag.x + 8, y: div.y },
        { x: frag.x + frag.width - 8, y: div.y },
      ]);
    }
  }

  for (const [i, act] of layout.activations.entries()) {
    const style = `fillColor=${ink(1)};fillOpacity=${num(ACTIVATION_ALPHA * 100)};strokeColor=${muted};strokeWidth=0.8;`;
    shape(`x-${i}`, "", style, act);
  }

  // Above the bars, so a bar never strikes through a guard.
  for (const [i, frag] of layout.fragments.entries()) {
    const guard = (id: string, text: string, baseline: number) =>
      shape(
        id,
        escapeXml(text),
        `${corner(2)}align=left;verticalAlign=middle;spacingLeft=4;fillColor=${fragmentSurface};strokeColor=none;${font(8.5, MONO, muted)}`,
        guardMask(frag, text, baseline),
      );
    if (frag.firstGuardText.length > 0) guard(`f-${i}-guard`, frag.firstGuardText, frag.firstGuardY);
    for (const [s, div] of frag.dividers.entries()) guard(`f-${i}-guard-${s}`, div.guardText, div.guardY);
  }

  for (const msg of layout.messages) {
    const color = onPaper(strokeColorForMessage(msg.styleKind, theme));
    const [endArrow, endFill] = ARROWS[msg.headEnd];
    const [startArrow, startFill] = ARROWS[msg.headStart];
    const style =
      `endArrow=${endArrow};endFill=${endFill};endSize=8;startArrow=${startArrow};startFill=${startFill};startSize=8;rounded=0;` +
      (msg.dashed ? "dashed=1;dashPattern=5 4;" : "") +
      `strokeColor=${color};strokeWidth=${msg.styleKind === "focal" ? "1.4" : "1.2"};` +
      (msg.uppercase ? font(8.5, MONO, color) : font(11, SANS, color)) +
      `labelBackgroundColor=${msg.insideFragment ? fragmentSurface : t.paper};`;
    line(`m-${msg.index}`, escapeXml(msg.displayText), style, route(msg), {
      x: msg.maskX + msg.maskWidth / 2,
      y: msg.maskY + msg.maskHeight / 2,
    });
  }

  for (const [i, note] of layout.notes.entries()) {
    const style =
      `${corner(4)}align=center;verticalAlign=middle;fillColor=${onPaper(t.paper2)};strokeColor=${onPaper(t.ruleSolid)};strokeWidth=0.9;` +
      font(10, SANS, onPaper(t.ink));
    shape(`n-${i}`, note.lines.map(escapeXml).join("<br>"), style, note);
  }

  for (const a of layout.actors) {
    const id = `a-${escapeXml(a.actor.id)}`;
    const look = actorTreatment(theme, a.actor.role);
    const fill = onPaper(look.fill);
    const sub = a.actor.sublabel ?? "";
    const html =
      `<b>${escapeXml(a.actor.label)}</b>` +
      (sub.length > 0 ? `<br><font face="${MONO}" color="${muted}" style="font-size: 9px;">${escapeXml(sub)}</font>` : "");
    const style =
      // Down a little, clear of the tag.
      `${corner(6)}align=center;verticalAlign=middle;spacingTop=12;fillColor=${fill};strokeColor=${onPaper(look.stroke)};` +
      (look.strokeDasharray !== undefined ? `dashed=1;dashPattern=${look.strokeDasharray.replaceAll(",", " ")};` : "") +
      font(12, SANS, onPaper(t.ink));
    shape(id, html, style, a);
    shape(
      `${id}-tag`,
      escapeXml(a.actor.tag),
      `${corner(2)}connectable=0;align=center;verticalAlign=middle;fillColor=none;strokeColor=${solid(look.tagStroke, fill)};strokeWidth=0.8;${font(7, MONO, solid(look.tagFill, fill))}`,
      { x: 8, y: 8, width: a.tagWidth, height: 12 },
      id,
    );
  }

  return mxFile({
    title: model.title,
    id: "arc-sequence-1",
    width: layout.width,
    height: layout.height,
    background: t.paper,
    cells,
  });
};
