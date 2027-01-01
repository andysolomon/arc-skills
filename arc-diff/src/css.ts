/** The one stylesheet for git diffs in HTML, adopting arc-design tokens, motion, and Arc card treatments. */
import { MONO, MOTION, SANS, SERIF, THEMES, type Mode, type Palette, type ThemeName } from "./themes.ts";

export interface Look {
  readonly theme: ThemeName | "page";
  readonly mode: Mode;
}

const PAGE_TOKENS: Readonly<Record<string, string>> = {
  paper: "var(--paper,var(--bg,__FALLBACK__))",
  surface: "var(--surface,__FALLBACK__)",
  ink: "var(--fg,__FALLBACK__)",
  dim: "var(--dim,__FALLBACK__)",
  line: "var(--line,__FALLBACK__)",
  accent: "var(--hi,__FALLBACK__)",
  onAccent: "var(--on-hi,__FALLBACK__)",
  link: "var(--link,__FALLBACK__)",
  ok: "var(--ok,__FALLBACK__)",
  bad: "var(--bad,__FALLBACK__)",
  warn: "var(--warn,__FALLBACK__)",
};

const colours = (palette: Palette, fromPage: boolean): string => {
  const bind = (key: keyof typeof PAGE_TOKENS, fallback: string) =>
    fromPage ? PAGE_TOKENS[key]!.replace("__FALLBACK__", fallback) : fallback;
  const entries = [
    `--ad-paper:${bind("paper", palette.paper)}`,
    `--ad-surface:${bind("surface", palette.backendFill)}`,
    `--ad-ink:${bind("ink", palette.ink)}`,
    `--ad-dim:${bind("dim", palette.dim)}`,
    `--ad-soft:${fromPage ? "var(--dim," + palette.soft + ")" : palette.soft}`,
    `--ad-line:${bind("line", palette.line)}`,
    `--ad-accent:${bind("accent", palette.accent)}`,
    `--ad-on-accent:${bind("onAccent", palette.onAccent)}`,
    `--ad-link:${bind("link", palette.link)}`,
    `--ad-ok:${bind("ok", palette.ok)}`,
    `--ad-bad:${bind("bad", palette.bad)}`,
    `--ad-warn:${bind("warn", palette.warn)}`,
  ];
  const derived = fromPage
    ? [
        "--ad-card-head:color-mix(in srgb,var(--ad-ink) 5%,var(--ad-surface))",
        "--ad-focal-head:color-mix(in srgb,var(--ad-accent) 12%,var(--ad-surface))",
        "--ad-add-bg:color-mix(in srgb,var(--ad-ok) 12%,var(--ad-surface))",
        "--ad-del-bg:color-mix(in srgb,var(--ad-bad) 12%,var(--ad-surface))",
        "--ad-add-hi:color-mix(in srgb,var(--ad-ok) 28%,var(--ad-surface))",
        "--ad-del-hi:color-mix(in srgb,var(--ad-bad) 28%,var(--ad-surface))",
        "--ad-add-gutter:color-mix(in srgb,var(--ad-ok) 18%,var(--ad-surface))",
        "--ad-del-gutter:color-mix(in srgb,var(--ad-bad) 18%,var(--ad-surface))",
      ]
    : [
        `--ad-card-head:${palette.cardHeader}`,
        `--ad-focal-head:${palette.focalHeader}`,
        `--ad-add-bg:${palette.addBg}`,
        `--ad-del-bg:${palette.delBg}`,
        `--ad-add-hi:${palette.addHi}`,
        `--ad-del-hi:${palette.delHi}`,
        `--ad-add-gutter:${palette.addGutter}`,
        `--ad-del-gutter:${palette.delGutter}`,
      ];
  return `:where(.arc-diff){${[...entries, ...derived].join(";")}}`;
};

const RULES = `
.arc-diff{container-type:inline-size;width:100%;margin:0;color:var(--ad-ink);font:14px/1.5 var(--ad-sans);text-align:left;direction:ltr}
.arc-diff *{box-sizing:border-box}
.ad-mono,.ad-num,.ad-code,.ad-path,.ad-hunk,.ad-badge,.ad-counts,.ad-eyebrow,.ad-legend-eyebrow{font-family:var(--ad-mono);font-variant-numeric:tabular-nums}
.ad-head{display:flex;flex-direction:column;gap:4px;margin:0 0 14px}
.ad-eyebrow{font-size:10.5px;font-weight:500;letter-spacing:.14em;text-transform:uppercase;color:var(--ad-dim);margin:0}
.ad-head-row{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px 16px}
.ad-title{font-weight:600;font-size:16px;letter-spacing:-.01em;margin:0;overflow-wrap:anywhere}
.ad-meta{display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-size:13px;color:var(--ad-dim)}
.ad-add-c{color:var(--ad-ok);font-weight:600}
.ad-del-c{color:var(--ad-bad);font-weight:600}
.ad-pill{display:inline-flex;width:64px;height:8px;border-radius:999px;overflow:hidden;background:color-mix(in srgb,var(--ad-line) 75%,transparent);gap:1px}
.ad-pill-add{background:var(--ad-ok);width:calc(var(--a,0) * 1%)}
.ad-pill-del{background:var(--ad-bad);width:calc(var(--d,0) * 1%)}

.ad-summary{border:1px solid var(--ad-line);border-radius:10px;background:var(--ad-surface);overflow:hidden;margin:0 0 16px}
.ad-sum-list{display:grid;grid-template-columns:auto minmax(140px,1.5fr) minmax(90px,1fr) auto;gap:0}
.ad-sum-row{display:grid;grid-column:1/-1;grid-template-columns:subgrid;align-items:center;gap:10px;padding:9px 12px;border-top:1px solid var(--ad-line);text-decoration:none;color:inherit}
.ad-sum-row:first-child{border-top:0}
.ad-sum-row.is-focal{box-shadow:inset 3px 0 0 var(--ad-accent);background:var(--ad-focal-head)}
.ad-sum-row.is-focal .ad-path{font-weight:600}
a.ad-sum-row:hover{background:var(--ad-card-head)}
a.ad-sum-row.is-focal:hover{background:var(--ad-focal-head)}
a.ad-sum-row:focus-visible,.ad-file>summary:focus-visible,.ad-raw>summary:focus-visible{outline:2px solid var(--ad-accent);outline-offset:2px}
.ad-badge{display:inline-flex;align-items:center;justify-content:center;font-size:9.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;padding:2px 6px;border-radius:4px;border:1px solid currentColor;line-height:1.2}
.ad-badge.is-ok{color:var(--ad-ok)}
.ad-badge.is-bad{color:var(--ad-bad)}
.ad-badge.is-accent{color:var(--ad-accent)}
.ad-badge.is-dim{color:var(--ad-dim)}
.ad-badge.is-warn{color:var(--ad-warn)}
.ad-path{font-size:12.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ad-track{display:flex;align-items:center;height:12px;border-radius:4px;overflow:hidden;background:color-mix(in srgb,var(--ad-line) 55%,transparent);gap:1px}
.ad-seg-add{height:100%;background:var(--ad-ok);width:calc(var(--add,0) * 1%);min-width:2px;border-radius:2px 0 0 2px}
.ad-seg-del{height:100%;background:var(--ad-bad);width:calc(var(--del,0) * 1%);min-width:2px;border-radius:0 2px 2px 0}
.ad-seg-add.is-only,.ad-seg-del.is-only{border-radius:2px}
.ad-seg-add.is-zero,.ad-seg-del.is-zero{display:none}
.ad-counts{display:flex;justify-content:flex-end;gap:8px;font-size:12px;white-space:nowrap}
.ad-zero{color:var(--ad-dim)}

.ad-files{display:flex;flex-direction:column;gap:14px}
.ad-file{border:1px solid var(--ad-line);border-radius:10px;background:var(--ad-surface);overflow:hidden}
.ad-file.is-focal{border:1.5px solid var(--ad-accent)}
.ad-file.is-deleted{border:1px dashed var(--ad-dim)}
.ad-file.is-renamed{border:1px dashed var(--ad-accent)}
.ad-file>summary{list-style:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;padding:9px 12px;background:var(--ad-card-head);border-bottom:1px solid var(--ad-line);cursor:pointer}
.ad-file.is-focal>summary{background:var(--ad-focal-head);border-bottom-color:color-mix(in srgb,var(--ad-accent) 45%,var(--ad-line))}
.ad-file>summary::-webkit-details-marker{display:none}
.ad-file:not([open])>summary{border-bottom:0}
.ad-file-id{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 220px}
.ad-chev{display:inline-block;width:12px;color:var(--ad-dim);font-size:11px}
.ad-file[open]>summary .ad-chev{transform:rotate(90deg)}
.ad-file-stat{display:flex;align-items:center;gap:10px;flex:none}
.ad-scroll{overflow-x:auto;background:var(--ad-surface)}
.ad-table{width:100%;border-collapse:collapse;table-layout:fixed;font:12.5px/1.55 var(--ad-mono);font-variant-numeric:tabular-nums}
.ad-table td{padding:0;vertical-align:top;border:0}
.ad-hunk-row td{padding:5px 12px;background:var(--ad-card-head);color:var(--ad-dim);font-size:11.5px;border-top:1px solid var(--ad-line);border-bottom:1px solid var(--ad-line);white-space:pre;overflow-x:auto}
.ad-hunk-row:first-child td{border-top:0}
.ad-hunk-ctx{color:var(--ad-ink);opacity:.78;margin-left:8px}
.ad-num{width:46px;padding:1px 8px;text-align:right;color:var(--ad-soft);user-select:none;white-space:nowrap;border-right:1px solid var(--ad-line)}
.ad-sign{width:22px;padding:1px 0;text-align:center;user-select:none;font-weight:700}
.ad-code{padding:1px 12px 1px 4px;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;tab-size:2}
.ad-row-add td{background:var(--ad-add-bg)}
.ad-row-add .ad-num,.ad-row-add .ad-sign{background:var(--ad-add-gutter)}
.ad-row-add .ad-num:first-child{box-shadow:inset 3px 0 0 var(--ad-ok)}
.ad-row-add .ad-sign{color:var(--ad-ok)}
.ad-row-del td{background:var(--ad-del-bg)}
.ad-row-del .ad-num,.ad-row-del .ad-sign{background:var(--ad-del-gutter)}
.ad-row-del .ad-num:first-child{box-shadow:inset 3px 0 0 var(--ad-bad)}
.ad-row-del .ad-sign{color:var(--ad-bad)}
.ad-row-ctx .ad-sign{color:var(--ad-dim);opacity:.45}
.ad-hl-add{background:var(--ad-add-hi);color:inherit;border-radius:3px;padding:0 1px}
.ad-hl-del{background:var(--ad-del-hi);color:inherit;border-radius:3px;padding:0 1px}
.ad-empty-cell{background:var(--ad-card-head)}
.ad-split-div{border-left:1px solid var(--ad-line)}
.ad-note-row td{padding:7px 12px;font-size:12px;color:var(--ad-dim);background:var(--ad-card-head);border-top:1px solid var(--ad-line)}
.ad-bin-note{padding:12px;margin:0;font-size:12.5px;color:var(--ad-dim)}

.ad-legend{margin:16px 0 0;padding:12px 0 0;border-top:1px solid var(--ad-line);display:flex;flex-direction:column;gap:8px}
.ad-legend-eyebrow{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:var(--ad-dim);margin:0}
.ad-legend-items{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:12px;color:var(--ad-dim)}
.ad-legend-item{display:inline-flex;align-items:center;gap:7px}
.ad-sw{display:inline-block;width:16px;height:10px;border-radius:3px}
.ad-sw-add{background:var(--ad-ok)}
.ad-sw-del{background:var(--ad-bad)}
.ad-sw-inline{background:var(--ad-add-hi);border:1px solid var(--ad-ok)}
.ad-sw-focal{background:var(--ad-focal-head);border:1.5px solid var(--ad-accent)}
.ad-sw-deleted-file{background:var(--ad-surface);border:1px dashed var(--ad-dim)}
.ad-sw-renamed-file{background:var(--ad-surface);border:1px dashed var(--ad-accent)}

.ad-raw{margin:16px 0 0;padding:12px 0 0;border-top:1px solid var(--ad-line);font-size:12px}
.ad-raw>summary{font-family:var(--ad-mono);font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--ad-dim);cursor:pointer;width:max-content}
.ad-raw pre{margin:10px 0 0;padding:12px;border:1px solid var(--ad-line);border-radius:8px;background:var(--ad-surface);overflow-x:auto;font:12px/1.5 var(--ad-mono);color:var(--ad-ink)}

@container (max-width:560px){
  .ad-sum-list{grid-template-columns:auto minmax(0,1fr) auto}
  .ad-sum-row{row-gap:6px}
  .ad-track{grid-column:1/-1;order:4}
  .ad-num{width:36px;padding:1px 5px;font-size:11px}
  .ad-code{font-size:12px}
}
@media (forced-colors:active){
  .ad-seg-add,.ad-seg-del,.ad-pill-add,.ad-pill-del,.ad-hl-add,.ad-hl-del,.ad-sw{forced-color-adjust:none}
}
@media (prefers-reduced-motion:no-preference){
  .ad-track{animation:ad-grow var(--ad-t-enter) var(--ad-ease) backwards;animation-delay:calc(var(--i,0) * var(--ad-stagger))}
  .ad-chev{transition:transform var(--ad-t-micro) var(--ad-ease)}
  a.ad-sum-row{transition:background-color var(--ad-t-micro) var(--ad-ease)}
}
@keyframes ad-grow{from{clip-path:inset(0 100% 0 0)}}
`;

/** The stylesheet for HTML pages or embedded fragments. */
export const diffCss = ({ theme, mode }: Look): string => {
  const fromPage = theme === "page";
  const picked = THEMES[fromPage ? "arc" : theme];
  const base = mode === "dark" ? picked.dark : picked.light;
  const darkRule = mode === "auto" ? `\n@media (prefers-color-scheme:dark){${colours(picked.dark, fromPage)}}` : "";
  const vars = [
    `--ad-sans:${fromPage ? `var(--sans,${SANS})` : SANS}`,
    `--ad-serif:${SERIF}`,
    `--ad-mono:${fromPage ? `var(--mono,${MONO})` : MONO}`,
    `--ad-ease:${fromPage ? `var(--ease,${MOTION.ease})` : MOTION.ease}`,
    `--ad-t-micro:${fromPage ? `var(--t-micro,${MOTION.micro})` : MOTION.micro}`,
    `--ad-t-state:${fromPage ? `var(--t-state,${MOTION.state})` : MOTION.state}`,
    `--ad-t-enter:${fromPage ? `var(--t-enter,${MOTION.enter})` : MOTION.enter}`,
    `--ad-stagger:${fromPage ? `var(--stagger,${MOTION.stagger})` : MOTION.stagger}`,
  ].join(";");
  return `:where(.arc-diff){${vars}}\n${colours(base, fromPage)}${darkRule}\n${RULES}`;
};
