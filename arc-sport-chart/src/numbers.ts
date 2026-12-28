/** How numbers are written, and how wide text is. */
import type { NumberStyle } from "./spec.ts";

const zero = (n: number): number => (n === 0 ? 0 : n); // -0 prints as "-0"
export const round = (n: number, places = 1): number => zero(Math.round(n * 10 ** places) / 10 ** places);

/** Two decimals from 1 up, three digits below it, so 0.00123 is never "0". */
export const short = (n: number, decimals?: number): string =>
  zero(n).toLocaleString("en-US", decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : Math.abs(n) >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 });

/** A number as its chart writes it: a share of 1 as a percentage, or with its unit, which a word takes after a space. */
export const label = (n: number, { unit, percent, decimals }: NumberStyle): string =>
  percent ? `${short(n * 100, decimals ?? 0)}%` : `${short(n, decimals)}${unit === "" ? "" : /^\p{L}/u.test(unit) ? ` ${unit}` : unit}`;

/** Seconds as minutes and seconds: 754 is 12:34. */
export const clock = (seconds: number): string => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

/** About `count` round numbers from `min` to `max`, both ends included when they are round. */
export const niceTicks = (min: number, max: number, count = 4): ReadonlyArray<number> => {
  const rough = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? rough;
  const ticks: Array<number> = [];
  for (let i = Math.ceil(min / step - 1e-9); i * step <= max + step * 1e-9; i++) ticks.push(round(i * step, 9));
  return ticks;
};

const wide = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︐-﹯＀-￦]|\p{Extended_Pictographic}/u;
/** How wide some text is, on the wide side, since the reader's font is unknown. */
export const widthOf = (text: string, size: number, bold = false): number => [...text].reduce((sum, letter) => sum + (wide.test(letter) ? 1.05 : bold ? 0.66 : 0.62), 0) * size;

/** The text on as many lines as `room` needs. A word longer than the room is cut. */
export const wrap = (text: string, size: number, room: number, bold = false): ReadonlyArray<string> => {
  const lines: Array<string> = [];
  let current = "";
  const push = () => { if (current !== "") lines.push(current); current = ""; };
  for (const word of text.split(/\s+/)) {
    if (current !== "" && widthOf(`${current} ${word}`, size, bold) > room) push();
    current = current === "" ? word : `${current} ${word}`;
    while (widthOf(current, size, bold) > room) {
      const letters = [...current];
      let fits = letters.length;
      while (fits > 1 && widthOf(letters.slice(0, fits).join(""), size, bold) > room) fits--;
      lines.push(letters.slice(0, fits).join(""));
      current = letters.slice(fits).join("");
    }
  }
  push();
  return lines;
};
