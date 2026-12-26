/**
 * The author's link, or `undefined` with a warning when opening it could run code. The SVG view drops
 * most of these by itself, but the draw.io page would keep them. Browsers skip spaces and control
 * characters in a scheme, so the test does too.
 */
export const safeLink = (href: string, warnings: Array<string>): string | undefined => {
  if (/^(?:javascript|vbscript|data):/i.test(href.replace(/[\u0000- \u007f-\u009f]/g, ""))) {
    warnings.push(`ignored unsafe link "${href}"`);
    return undefined;
  }
  return href.trim();
};
