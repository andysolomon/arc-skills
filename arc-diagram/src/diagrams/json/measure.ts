import { isWideChar, snap4 } from "../shared/text.ts";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/** In Geist Mono a space is as wide as a letter, 0.6em, which matters in values such as indented blocks. */
const unitsOf = (grapheme: string): number =>
  PICTOGRAPHIC.test(grapheme) ? 1.3 : isWideChar(grapheme.codePointAt(0) ?? 0) ? 1 : 0.62;

const unitsIn = (text: string): number => {
  let units = 0;
  for (const { segment } of segmenter.segment(text)) units += unitsOf(segment);
  return units;
};

/** Width of text in Geist Mono. */
export const monoWidth = (text: string, fontSize: number): number => snap4(Math.ceil(unitsIn(text) * fontSize));

/** Breaks text at spaces into lines of at most `width`, and inside a word that is longer than that. */
export const wrapMono = (text: string, width: number, fontSize: number): ReadonlyArray<string> => {
  const most = Math.max(1.3, width / fontSize);
  if (unitsIn(text) <= most) return [text];
  const lines: Array<string> = [];
  let line: string | undefined;
  for (const word of text.split(" ")) {
    if (line !== undefined && unitsIn(`${line} ${word}`) <= most) {
      line = `${line} ${word}`;
      continue;
    }
    if (line !== undefined) lines.push(line);
    line = "";
    let units = 0;
    for (const { segment } of segmenter.segment(word)) {
      const more = unitsOf(segment);
      if (units + more > most) {
        lines.push(line);
        line = "";
        units = 0;
      }
      line += segment;
      units += more;
    }
  }
  return [...lines, line ?? ""];
};
