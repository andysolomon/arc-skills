/** What a source calls a legend's items: `%% @arc legend "Dotted link"="Async"`, by the name replaced. */
export type LegendNames = Readonly<Record<string, string>>;

export interface LegendOptions {
  readonly showLegend?: boolean | undefined;
  readonly legendNames?: LegendNames | undefined;
  /** Where to report a name the legend doesn't have. */
  readonly warnings?: Array<string> | undefined;
}

const keyOf = (name: string): string => name.trim().toLowerCase();

/** The legend's items under the source's own names. One renamed to nothing is left out. */
export const renameLegend = <I extends { readonly label: string }>(items: ReadonlyArray<I>, options: LegendOptions): ReadonlyArray<I> => {
  const wanted = Object.entries(options.legendNames ?? {});
  if (wanted.length === 0) return items;
  const names = new Map(wanted.map(([from, to]) => [keyOf(from), to.trim()]));
  for (const [from] of wanted) {
    if (options.showLegend === false || items.some((i) => keyOf(i.label) === keyOf(from))) continue;
    const has = items.length > 0 ? `it has ${items.map((i) => `"${i.label}"`).join(", ")}` : "it is empty";
    const warning = `the legend has no "${from}" to rename: ${has}`;
    // A layout may be tried more than once
    if (options.warnings?.includes(warning) === false) options.warnings.push(warning);
  }
  return items.flatMap((i) => {
    const name = names.get(keyOf(i.label));
    return name === undefined ? [i] : name === "" ? [] : [{ ...i, label: name }];
  });
};
