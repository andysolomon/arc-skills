import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The bundled fonts: Geist and Newsreader, both under the SIL Open Font License kept beside them. */
const FONT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "fonts");

/**
 * Whole fonts, for the PNG rasterizer. The `.woff2` files are cut down to Latin, punctuation and
 * arrows for embedding; text in another script falls through to the reader's own fonts.
 */
export const PNG_FONT_FILES: ReadonlyArray<string> = ["Geist-Regular.ttf", "Geist-SemiBold.ttf", "GeistMono-Regular.ttf"].map(
  (file) => join(FONT_DIR, file),
);

interface FontFace {
  readonly family: string;
  readonly weight: number;
  readonly file: string;
}

const DIAGRAM_FACES: ReadonlyArray<FontFace> = [
  { family: "Geist", weight: 400, file: "Geist-Regular.woff2" },
  { family: "Geist", weight: 600, file: "Geist-SemiBold.woff2" },
  { family: "Geist Mono", weight: 400, file: "GeistMono-Regular.woff2" },
];

/** Newsreader is only in a page's title, so SVG files go without it. */
const PAGE_FACES: ReadonlyArray<FontFace> = [
  ...DIAGRAM_FACES,
  { family: "Newsreader", weight: 400, file: "Newsreader-Regular.woff2" },
];

const loaded = new Map<string, string>();

const fontFaceCss = (faces: ReadonlyArray<FontFace>): string =>
  faces
    .map(({ family, weight, file }) => {
      const data = loaded.get(file) ?? readFileSync(join(FONT_DIR, file)).toString("base64");
      loaded.set(file, data);
      return `@font-face { font-family: "${family}"; font-weight: ${weight}; src: url(data:font/woff2;base64,${data}) format("woff2"); }`;
    })
    .join("\n");

export const pageFontCss = (): string => fontFaceCss(PAGE_FACES);

/** Puts the fonts a diagram is set in inside its SVG, so it looks the same wherever it is opened. */
export const embedSvgFonts = (svg: string): string => {
  const faces = DIAGRAM_FACES.filter((f) => f.family !== "Geist Mono" || svg.includes("Geist Mono"));
  return svg.replace(/<svg\b[^>]*>(?:<title\b[^>]*>[^<]*<\/title>)?(?:<desc\b[^>]*>[^<]*<\/desc>)?/i, (head) => `${head}<style>${fontFaceCss(faces)}</style>`);
};
