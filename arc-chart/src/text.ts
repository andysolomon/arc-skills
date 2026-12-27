const ENTITIES: Readonly<Record<string, string>> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", nbsp: " " };
/** Text as a reader sees it: Mermaid's `#quot;` and `#35;`, which it hands on as `&quot;` and `&#35;`, are letters, `<br>` is a space, and a markdown string loses its marks. */
export const clean = (text: string): string => {
  const inner = /^`([\s\S]*)`$/.exec(text.trim());
  return (inner === null ? text : inner[1]!.replace(/\*\*|__|\*/g, ""))
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/&?#(\d{1,7});|[&#](\w+);/g, (whole, code: string | undefined, name: string | undefined) => (code !== undefined ? (Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : whole) : (ENTITIES[name!] ?? whole)))
    .replace(/\s+/g, " ")
    .trim();
};
