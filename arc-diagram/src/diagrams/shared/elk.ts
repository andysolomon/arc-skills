import ElkBundle from "elkjs/lib/elk.bundled.js";

// The typings declare an ES default export, but the CommonJS bundle sets `module.exports` to the
// constructor itself, which is what Node hands an ES import as its default.
const ElkConstructor = ((ElkBundle as unknown as { readonly default?: unknown }).default ??
  ElkBundle) as unknown as typeof ElkBundle.default;

/** One ELK instance for every layout: it keeps no state between calls. */
export const elk = new ElkConstructor();
