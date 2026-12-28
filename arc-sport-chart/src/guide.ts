/** What a chart's JSON takes, as `kinds` prints it. It is here and not in the skill's text, so it is checked with the code beside it. */
import { KINDS, SHAPES, TONES } from "./spec.ts";
import { SURFACE_NAMES, SURFACE_NOTES, surfaceOf } from "./surfaces.ts";

const KIND_NOTES: Readonly<Record<(typeof KINDS)[number], ReadonlyArray<string>>> = {
  events: [
    'where things happened: "events": [{"x", "y", "side", "result", "label", "value", "to": [x, y]}]',
    `"result" picks the shape, in the order ${SHAPES.join(", ")}, or by "shapes": {"goal": "star"}`,
    '"value" sets the size (a shot\'s chance, a hit\'s speed), and "to" draws an arrow (a pass, a carry)',
  ],
  zones: [
    'how many by zone: "grid": [zones along the length, zones across], and "events" to count, or "cells": [{"col", "row", "value"}]',
    '"side" counts one side\'s events; "max" gives two charts one scale; "unit", "percent", "decimals" write the numbers',
  ],
  density: ['where events lie thickest: "events", and as needed "side" and "bandwidth" (how far one event spreads, in the ground\'s units)'],
  tracks: [
    'how players and the ball moved: "tracks": [{"side", "label", "ball": true, "points": [{"t", "x", "y"}]}], with t in seconds',
    'the html and svg play the run; --at draws one second of it, and the mp4 format films it; "duration" holds the end',
  ],
  timeline: [
    'a number over the game\'s clock: "periods": [{"name", "length"}] in seconds, "series": [{"side", "name", "points": [{"t", "value"}]}]',
    't counts seconds from the start of the game; "step": true holds each value until the next (a score, a running total)',
    '"range": [min, max]; "percent": true for shares of 1; "moments": [{"t", "side", "result", "label"}] marks the line',
    '"baseline": with two sides and one series, over the line is the series\' side and under it the other (a chance to win)',
  ],
  periods: ['the score by period: "periods": ["Q1", "Q2"], "scores": [{"side", "values": [7, 3], "total"}]; a total left out is the sum'],
  compare: ['one side against the other: two "sides", and "stats": [{"name", "values": [first side, second side], "unit", "percent", "decimals"}]'],
};

export const guide = (): string =>
  [
    'A chart is one JSON object, and "chart" names its kind. Every kind takes "title", "note" (a line under the chart, such as where',
    `the numbers are from) and "sides": [{"id", "name", "color": "#rrggbb"}], ${TONES.length} at most. A side that a mark names and the list lacks is added.`,
    "A side's colour says who, and a mark's shape says what happened, so neither is needed to read the other.",
    "",
    "Kinds",
    ...KINDS.flatMap((kind) => KIND_NOTES[kind].map((line, i) => `  ${(i === 0 ? kind : "").padEnd(10)}${line}`)),
    "",
    'Grounds, for events, zones, density and tracks: "surface" names one. x runs along the length, toward the end a side attacks,',
    "and y runs across from the top edge as the ground is drawn.",
    ...SURFACE_NAMES.map((name) => `  ${name.padEnd(12)}${SURFACE_NOTES[name]}`),
    '  "view"      "full", or "half" for the half a side attacks; or "span": [from, to] along the length, to draw that part',
    '  "orient"    "across" (attack to the right), or "up" (attack to the top)',
    `  "extent"    [length, width] that your numbers run to, when it is not the ground's own: [120, 80], [100, 100] (soccer's own is [${surfaceOf("soccer").length}, ${surfaceOf("soccer").width}])`,
    '  "yUp"       true when your y grows from the bottom edge',
    "",
    "The examples folder has one chart of each kind to copy from.",
  ].join("\n");
