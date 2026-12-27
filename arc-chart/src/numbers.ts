/** How numbers are written. A label may round; `exact` never does. */

const zero = (n: number): number => (n === 0 ? 0 : n); // -0 prints as "-0"

/** Two decimals from 1 up, three digits below it, so 0.00123 is never "0". */
export const short = (n: number, decimals?: number): string =>
  zero(n).toLocaleString("en-US", decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : Math.abs(n) >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 });

export const exact = (n: number, decimals = 0): string => zero(n).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: 20 });

export interface NumberStyle {
  readonly unit?: string;
  readonly prefix?: string;
  readonly decimals?: number;
}

const dress = (n: number, digits: string, { unit = "", prefix = "" }: NumberStyle): string => {
  const [one, many = one] = unit.split("|");
  return `${digits.startsWith("-") ? "-" : ""}${prefix}${digits.replace(/^-/, "")}${n === 1 ? one : many}`;
};
const NONE = "no data";
export const label = (n: number | null, style: NumberStyle): string => (n === null ? NONE : dress(n, short(n, style.decimals), style));
export const cell = (n: number | null, style: NumberStyle): string => (n === null ? NONE : dress(n, exact(n, style.decimals), style));

const compact = (n: number): string => {
  const size = Math.abs(n);
  const [by, letter] = size >= 1e9 ? [1e9, "B"] : size >= 1e6 ? [1e6, "M"] : size >= 1e4 ? [1e3, "k"] : [1, ""];
  return `${short(n / by)}${letter}`;
};
/** Axis labels: 20k in place of 20,000, unless two of them would then read the same. */
export const tickLabels = (ticks: ReadonlyArray<number>): ReadonlyArray<string> => {
  const small = ticks.map(compact);
  return new Set(small).size === ticks.length ? small : ticks.map((tick) => exact(tick));
};

/** A share in percent. It says 0% and 100% only when that is so. */
export const percent = (part: number, whole: number): string => {
  const share = (part / whole) * 100;
  if (part === 0 || part === whole) return `${share}%`;
  const digits = share < 10 || share > 99 ? Math.round(share * 10) / 10 : Math.round(share);
  return digits === 0 ? "<0.1%" : digits === 100 ? ">99.9%" : `${digits}%`;
};

const wide = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︐-﹯＀-￦]|\p{Extended_Pictographic}/u;
/** How wide some text is, on the wide side, since the reader's font is unknown. */
export const widthOf = (text: string, size: number, bold = false): number => [...text].reduce((sum, letter) => sum + (wide.test(letter) ? 1.05 : bold ? 0.66 : 0.62), 0) * size;
