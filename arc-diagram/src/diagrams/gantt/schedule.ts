import type { GanttExcludedSpan, GanttGroupHeader, GanttTick } from "./model.ts";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MAX_PUSHED_DAYS = 10_000;
const MAX_TICKS = 80;
const MAX_EXCLUDED_SCAN_DAYS = 180;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

const WEEKDAYS = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
] as const;

const WEEKDAY_INDEX: Readonly<Record<string, number>> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const pad2 = (n: number): string => String(Math.trunc(n)).padStart(2, "0");
const pad3 = (n: number): string => String(Math.trunc(n)).padStart(3, "0");
const pad4 = (n: number): string => String(Math.trunc(n)).padStart(4, "0");

interface ParsedFields {
  year?: number;
  month?: number;
  day?: number;
  hours?: number;
  minutes?: number;
  seconds?: number;
  ms?: number;
  afternoon?: boolean;
  offsetMin?: number;
}

const TOKEN_RE = /(\[[^\]]*\])|(YYYY|YY|MMMM|MMM|MM|M|DD|D|HH|H|hh|h|mm|m|ss|s|SSS|A|a|Q|X|x|ZZ|Z)|([^[\]A-Za-z]+)/g;

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Formats a UTC millisecond timestamp according to a Mermaid/dayjs `dateFormat` template.
 */
export const formatDate = (ms: number, template: string): string => {
  const d = new Date(ms);
  const hours24 = d.getUTCHours();
  const hours12 = hours24 % 12 || 12;
  return template.replace(TOKEN_RE, (full, literal?: string, token?: string) => {
    if (literal !== undefined) return literal.slice(1, -1);
    if (token === undefined) return full;
    switch (token) {
      case "YYYY": return pad4(d.getUTCFullYear());
      case "YY": return pad2(d.getUTCFullYear() % 100);
      case "MMMM": return MONTHS[d.getUTCMonth()]!;
      case "MMM": return MONTHS[d.getUTCMonth()]!.slice(0, 3);
      case "MM": return pad2(d.getUTCMonth() + 1);
      case "M": return String(d.getUTCMonth() + 1);
      case "DD": return pad2(d.getUTCDate());
      case "D": return String(d.getUTCDate());
      case "HH": return pad2(hours24);
      case "H": return String(hours24);
      case "hh": return pad2(hours12);
      case "h": return String(hours12);
      case "mm": return pad2(d.getUTCMinutes());
      case "m": return String(d.getUTCMinutes());
      case "ss": return pad2(d.getUTCSeconds());
      case "s": return String(d.getUTCSeconds());
      case "SSS": return pad3(d.getUTCMilliseconds());
      case "A": return hours24 < 12 ? "AM" : "PM";
      case "a": return hours24 < 12 ? "am" : "pm";
      case "Q": return String(Math.floor(d.getUTCMonth() / 3) + 1);
      case "X": return String(Math.floor(ms / 1000));
      case "x": return String(Math.trunc(ms));
      case "Z": return "+00:00";
      case "ZZ": return "+0000";
      default: return full;
    }
  });
};

const monthLookup = (name: string, short: boolean): number | undefined => {
  const lower = name.toLowerCase();
  const idx = MONTHS.findIndex((m) => (short ? m.slice(0, 3) : m).toLowerCase() === lower);
  return idx >= 0 ? idx + 1 : undefined;
};

/**
 * Parses a date string strictly against a Mermaid `dateFormat` template, in UTC.
 * When `allowIsoFallback` is true, also accepts standard ISO-8601 date strings (matching Mermaid's `readStartDate`).
 */
export const parseDate = (
  raw: string,
  template: string,
  allowIsoFallback = false,
): number | undefined => {
  const input = raw.trim();
  const fmt = (template.trim() || "YYYY-MM-DD");
  if (input === "") return undefined;

  if (fmt === "x" && /^\d+$/.test(input)) return Number(input);
  if (fmt === "X" && /^\d+$/.test(input)) return Number(input) * 1000;

  const parts: Array<{ readonly token?: string; readonly pattern: string }> = [];
  let lastIndex = 0;
  for (const m of fmt.matchAll(TOKEN_RE)) {
    if (m.index > lastIndex) {
      parts.push({ pattern: escapeRegex(fmt.slice(lastIndex, m.index)) });
    }
    lastIndex = m.index + m[0].length;
    const [, literal, token] = m;
    if (literal !== undefined) {
      parts.push({ pattern: escapeRegex(literal.slice(1, -1)) });
    } else if (token !== undefined) {
      const pat = ((): string => {
        switch (token) {
          case "YYYY": return "(\\d{4})";
          case "YY": return "(\\d{2})";
          case "MMMM": return `(${MONTHS.join("|")})`;
          case "MMM": return `(${MONTHS.map((n) => n.slice(0, 3)).join("|")})`;
          case "MM": return "(\\d{2})";
          case "M": return "(\\d{1,2})";
          case "DD": return "(\\d{2})";
          case "D": return "(\\d{1,2})";
          case "HH": case "hh": return "(\\d{2})";
          case "H": case "h": return "(\\d{1,2})";
          case "mm": return "(\\d{2})";
          case "m": return "(\\d{1,2})";
          case "ss": return "(\\d{2})";
          case "s": return "(\\d{1,2})";
          case "SSS": return "(\\d{3})";
          case "A": return "(AM|PM)";
          case "a": return "(am|pm)";
          case "Q": return "([1-4])";
          case "X": case "x": return "(\\d+)";
          case "Z": case "ZZ": return "(Z|[+-]\\d{2}:?\\d{2})";
          default: return escapeRegex(token);
        }
      })();
      parts.push({ token, pattern: pat });
    } else {
      parts.push({ pattern: escapeRegex(m[0]) });
    }
  }
  if (lastIndex < fmt.length) {
    parts.push({ pattern: escapeRegex(fmt.slice(lastIndex)) });
  }

  const re = new RegExp(`^${parts.map((p) => p.pattern).join("")}$`, "i");
  const match = re.exec(input);
  if (match !== null) {
    const fields: ParsedFields = {};
    let group = 1;
    let is12h = false;
    for (const part of parts) {
      if (part.token === undefined) continue;
      const val = match[group++]!;
      switch (part.token) {
        case "YYYY": fields.year = Number(val); break;
        case "YY": { const y = Number(val); fields.year = y + (y > 68 ? 1900 : 2000); break; }
        case "MMMM": { const mo = monthLookup(val, false); if (mo === undefined) return undefined; fields.month = mo; break; }
        case "MMM": { const mo = monthLookup(val, true); if (mo === undefined) return undefined; fields.month = mo; break; }
        case "MM": case "M": fields.month = Number(val); break;
        case "DD": case "D": fields.day = Number(val); break;
        case "HH": case "H": fields.hours = Number(val); break;
        case "hh": case "h": fields.hours = Number(val); is12h = true; break;
        case "mm": case "m": fields.minutes = Number(val); break;
        case "ss": case "s": fields.seconds = Number(val); break;
        case "SSS": fields.ms = Number(val); break;
        case "A": case "a": fields.afternoon = val.toLowerCase() === "pm"; break;
        case "Q": fields.month = (Number(val) - 1) * 3 + 1; break;
        case "X": return Number(val) * 1000;
        case "x": return Number(val);
        case "Z": case "ZZ": {
          if (val.toUpperCase() === "Z") fields.offsetMin = 0;
          else {
            const sign = val.startsWith("-") ? -1 : 1;
            const digits = val.slice(1).replace(":", "");
            fields.offsetMin = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
          }
          break;
        }
      }
    }
    const year = fields.year ?? 2026;
    const month = fields.month ?? 1;
    const day = fields.day ?? 1;
    let hours = fields.hours ?? 0;
    const minutes = fields.minutes ?? 0;
    const seconds = fields.seconds ?? 0;
    const ms = fields.ms ?? 0;
    if (is12h) {
      if (hours < 1 || hours > 12) return undefined;
      if (fields.afternoon !== undefined) {
        if (fields.afternoon && hours < 12) hours += 12;
        if (!fields.afternoon && hours === 12) hours = 0;
      }
    }
    if (month < 1 || month > 12 || day < 1 || day > 31 || hours > 23 || minutes > 59 || seconds > 59) {
      return undefined;
    }
    const utc = Date.UTC(year, month - 1, day, hours, minutes, seconds, ms) - (fields.offsetMin ?? 0) * MINUTE;
    const check = new Date(utc + (fields.offsetMin ?? 0) * MINUTE);
    // Reject rolled-over dates like Feb 31.
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
      return undefined;
    }
    return utc;
  }

  if (allowIsoFallback) {
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(input);
    if (iso !== null) {
      const y = Number(iso[1]);
      const mo = Number(iso[2]);
      const d = Number(iso[3]);
      const h = Number(iso[4] ?? 0);
      const mi = Number(iso[5] ?? 0);
      const s = Number(iso[6] ?? 0);
      const utc = Date.UTC(y, mo - 1, d, h, mi, s);
      const check = new Date(utc);
      if (check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === d) {
        return utc;
      }
    }
  }
  return undefined;
};

export type DurationUnit = "ms" | "s" | "m" | "h" | "d" | "w" | "M" | "y";

const DURATION_RE = /^(\d+(?:\.\d+)?)(ms|s|m|h|d|w|M|y)$/;

export const parseDuration = (raw: string): { readonly value: number; readonly unit: DurationUnit } | undefined => {
  const m = DURATION_RE.exec(raw.trim());
  if (m === null) return undefined;
  return { value: Number.parseFloat(m[1]!), unit: m[2] as DurationUnit };
};

export const addDuration = (startMs: number, value: number, unit: DurationUnit): number => {
  switch (unit) {
    case "ms": return startMs + value;
    case "s": return startMs + value * SECOND;
    case "m": return startMs + value * MINUTE;
    case "h": return startMs + value * HOUR;
    case "d": return startMs + value * DAY;
    case "w": return startMs + value * WEEK;
    case "M": {
      if (Number.isInteger(value)) {
        const d = new Date(startMs);
        const origDay = d.getUTCDate();
        d.setUTCDate(1);
        d.setUTCMonth(d.getUTCMonth() + value);
        const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
        d.setUTCDate(Math.min(origDay, lastDay));
        return d.getTime();
      }
      return startMs + Math.round(value * 30 * DAY);
    }
    case "y": {
      if (Number.isInteger(value)) {
        const d = new Date(startMs);
        const origDay = d.getUTCDate();
        const origMonth = d.getUTCMonth();
        d.setUTCDate(1);
        d.setUTCFullYear(d.getUTCFullYear() + value);
        d.setUTCMonth(origMonth);
        const lastDay = new Date(Date.UTC(d.getUTCFullYear(), origMonth + 1, 0)).getUTCDate();
        d.setUTCDate(Math.min(origDay, lastDay));
        return d.getTime();
      }
      return startMs + Math.round(value * 365 * DAY);
    }
  }
};

export const formatDuration = (ms: number): string => {
  if (ms <= 0) return "0d";
  if (ms < SECOND) return `${Math.round(ms)}ms`;
  if (ms < MINUTE) {
    const s = ms / SECOND;
    return Number.isInteger(s) ? `${s}s` : `${Math.round(s * 10) / 10}s`;
  }
  if (ms < HOUR) return `${Math.round(ms / MINUTE)}m`;
  if (ms < DAY) {
    const h = ms / HOUR;
    return Number.isInteger(h) ? `${h}h` : `${Math.round(h * 10) / 10}h`;
  }
  const days = ms / DAY;
  if (days >= 14 && days % 7 === 0) return `${days / 7}w`;
  return Number.isInteger(days) ? `${days}d` : `${Math.round(days * 10) / 10}d`;
};

/** A duration as its author wrote it. `M` becomes `mo`, so it is not read as minutes. */
const authoredDuration = (value: number, unit: DurationUnit): string => `${value}${unit === "M" ? "mo" : unit}`;

/**
 * Names one moment, such as a milestone's or today's. The axis format is used when it says which
 * day (or, within a day, what time) it is; otherwise the label says as much as the chart needs.
 */
export const formatMoment = (
  ms: number,
  chart: { readonly startMs: number; readonly endMs: number; readonly dateFormat: string },
  axisFormat = "",
): string => {
  const timeOnly = !/[YDMxX]/.test(chart.dateFormat);
  const withinDay = chart.endMs - chart.startMs <= DAY;
  const namesDay = /%j/.test(axisFormat) || (/%[mbB]/.test(axisFormat) && /%[de]/.test(axisFormat));
  const namesTime = /%[HI]/.test(axisFormat) && (withinDay || timeOnly);
  if (namesDay || namesTime) return formatAxisTick(ms, axisFormat);
  if (timeOnly) return formatAxisTick(ms, "%H:%M");
  const timed = ms % DAY !== 0;
  if (timed && withinDay) return formatAxisTick(ms, "%H:%M");
  const years = new Date(chart.startMs).getUTCFullYear() !== new Date(chart.endMs).getUTCFullYear();
  return formatAxisTick(ms, `%b %d${years ? " %Y" : ""}${timed ? " %H:%M" : ""}`);
};

const isExcludedDay = (
  utcMs: number,
  dateFormat: string,
  includes: ReadonlySet<string>,
  excludes: ReadonlySet<string>,
  weekendStart: number,
): boolean => {
  if (excludes.size === 0) return false;
  const formatted = formatDate(utcMs, dateFormat);
  const iso = formatDate(utcMs, "YYYY-MM-DD");
  if (includes.has(formatted) || includes.has(iso)) return false;
  const dow = new Date(utcMs).getUTCDay();
  const isoDow = dow === 0 ? 7 : dow;
  if (excludes.has("weekends") && (isoDow === weekendStart || isoDow === weekendStart + 1)) return true;
  if (excludes.has(WEEKDAYS[dow]!.toLowerCase())) return true;
  return excludes.has(formatted) || excludes.has(iso);
};

export interface RawScheduleTask {
  readonly index: number;
  readonly id: string;
  readonly text: string;
  readonly tags: ReadonlyArray<string>;
  readonly start?: string | undefined;
  readonly end: string;
  readonly prevId?: string | undefined;
}

export interface ScheduledTaskResult {
  readonly index: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly barEndMs: number;
  readonly durationLabel: string;
  readonly dependencies: ReadonlyArray<{ readonly targetIndex: number; readonly kind: "after" | "until" }>;
}

export interface ScheduleOutcome {
  readonly tasks: ReadonlyArray<ScheduledTaskResult>;
  readonly warnings: ReadonlyArray<string>;
}

const AFTER_RE = /^after\s+(.+)$/i;
const UNTIL_RE = /^until\s+(.+)$/i;

/**
 * Resolves start/end UTC timestamps and explicit `after`/`until` dependencies for every task, by
 * Mermaid's rules for forward references, `excludes`, `includes` and `inclusiveEndDates`. It differs
 * in one: an end the author fixed, by `until` or a date in any `dateFormat`, is never pushed past
 * excluded days. Mermaid keeps only ends written as `YYYY-MM-DD`.
 */
export const scheduleTasks = (input: {
  readonly tasks: ReadonlyArray<RawScheduleTask>;
  readonly dateFormat: string;
  readonly includes: ReadonlyArray<string>;
  readonly excludes: ReadonlyArray<string>;
  readonly weekend: "friday" | "saturday";
  readonly inclusiveEndDates: boolean;
}): { readonly ok: true; readonly value: ScheduleOutcome } | { readonly ok: false; readonly reason: string } => {
  const fmt = input.dateFormat.trim() || "YYYY-MM-DD";
  const includes = new Set(input.includes.map((s) => s.trim()).filter((s) => s !== ""));
  const excludes = new Set(input.excludes.map((s) => s.trim().toLowerCase()).filter((s) => s !== ""));
  // Keep original case for custom date formats too.
  for (const s of input.excludes) {
    const trimmed = s.trim();
    if (trimmed !== "") excludes.add(trimmed);
  }
  const weekendStart = input.weekend === "friday" ? 5 : 6;
  const byId = new Map<string, number>();
  input.tasks.forEach((t, i) => byId.set(t.id, i));

  interface State {
    startMs?: number;
    endMs?: number;
    barEndMs?: number;
    durationLabel?: string;
    processed: boolean;
    deps: Array<{ readonly targetIndex: number; readonly kind: "after" | "until" }>;
  }
  const states: Array<State> = input.tasks.map(() => ({ processed: false, deps: [] }));
  const waitStart = new Map<number, Array<number>>();
  const waitEnd = new Map<number, Array<number>>();
  const remaining = new Map<number, number>();
  let nextWave: Array<number> = [];
  const warnings: Array<string> = [];

  const defer = (waiter: number, targets: ReadonlyArray<number>, table: Map<number, Array<number>>): void => {
    const unique = [...new Set(targets)];
    for (const target of unique) {
      const list = table.get(target);
      if (list === undefined) table.set(target, [waiter]);
      else list.push(waiter);
    }
    remaining.set(waiter, unique.length);
  };

  const wake = (target: number, table: Map<number, Array<number>>): void => {
    const waiters = table.get(target);
    if (waiters === undefined) return;
    table.delete(target);
    for (const w of waiters) {
      const left = (remaining.get(w) ?? 0) - 1;
      if (left <= 0) {
        remaining.delete(w);
        nextWave.push(w);
      } else {
        remaining.set(w, left);
      }
    }
  };

  let fatalError: string | undefined;

  const compile = (i: number): void => {
    if (fatalError !== undefined) return;
    const task = input.tasks[i]!;
    const st = states[i]!;
    if (st.processed) return;

    if (st.startMs === undefined) {
      let startMs: number | undefined;
      if (task.start !== undefined) {
        const after = AFTER_RE.exec(task.start.trim());
        if (after !== null) {
          const ids = after[1]!.trim().split(/\s+/).filter((s) => s !== "");
          const refs: Array<number> = [];
          for (const refId of ids) {
            const idx = byId.get(refId);
            if (idx === undefined) warnings.push(`task "${task.text.trim()}" refers to unknown task "${refId}"`);
            else refs.push(idx);
          }
          if (refs.length === 0) {
            fatalError = `task "${task.text.trim()}" references no known task in "${task.start.trim()}"`;
            return;
          }
          const pending = refs.filter((r) => states[r]!.endMs === undefined);
          if (pending.length > 0) {
            defer(i, pending, waitEnd);
            return;
          }
          startMs = Math.max(...refs.map((r) => states[r]!.endMs!));
          for (const r of refs) st.deps.push({ targetIndex: r, kind: "after" });
        } else {
          startMs = parseDate(task.start, fmt, true);
          if (startMs === undefined) {
            fatalError = `could not parse start date "${task.start.trim()}" with format "${fmt}"`;
            return;
          }
        }
      } else {
        const prev = task.prevId !== undefined ? byId.get(task.prevId) : undefined;
        if (prev === undefined) {
          fatalError = `task "${task.text.trim()}" has no start date`;
          return;
        }
        const prevEnd = states[prev]!.endMs;
        if (prevEnd === undefined) {
          defer(i, [prev], waitEnd);
          return;
        }
        startMs = prevEnd;
      }
      st.startMs = startMs;
      wake(i, waitStart);
    }

    const endRaw = task.end.trim();
    let endMs: number | undefined;
    let manualEnd = false;

    const until = UNTIL_RE.exec(endRaw);
    if (until !== null) {
      const ids = until[1]!.trim().split(/\s+/).filter((s) => s !== "");
      const refs: Array<number> = [];
      for (const refId of ids) {
        const idx = byId.get(refId);
        if (idx === undefined) warnings.push(`task "${task.text.trim()}" refers to unknown task "${refId}"`);
        else refs.push(idx);
      }
      if (refs.length === 0) {
        fatalError = `task "${task.text.trim()}" references no known task in "${endRaw}"`;
        return;
      }
      const pending = refs.filter((r) => states[r]!.startMs === undefined);
      if (pending.length > 0) {
        defer(i, pending, waitStart);
        return;
      }
      endMs = Math.min(...refs.map((r) => states[r]!.startMs!));
      manualEnd = true;
      for (const r of refs) st.deps.push({ targetIndex: r, kind: "until" });
    } else {
      const parsedEnd = parseDate(endRaw, fmt, false);
      if (parsedEnd !== undefined) {
        endMs = input.inclusiveEndDates ? parsedEnd + DAY : parsedEnd;
        manualEnd = true;
      } else {
        const dur = parseDuration(endRaw);
        if (dur !== undefined) {
          endMs = addDuration(st.startMs, dur.value, dur.unit);
          st.durationLabel = authoredDuration(dur.value, dur.unit);
        } else {
          warnings.push(`could not parse duration "${endRaw}" for task "${task.text.trim()}"`);
          endMs = st.startMs;
        }
      }
    }

    if (endMs < st.startMs) {
      warnings.push(`task "${task.text.trim()}" ends before it starts; clamped to zero duration`);
      endMs = st.startMs;
    }

    // Push duration-based ends past excluded days. As in Mermaid, the bar stops where the work does:
    // before the excluded days that the pushed end lies behind.
    let barEndMs = endMs;
    if (excludes.size > 0 && !manualEnd && endMs > st.startMs) {
      let day = st.startMs + DAY;
      let pushedEnd = endMs;
      let steps = 0;
      let excluded = false;
      while (day <= pushedEnd) {
        if (!excluded) barEndMs = pushedEnd;
        excluded = isExcludedDay(day, fmt, includes, excludes, weekendStart);
        if (excluded) {
          pushedEnd += DAY;
          steps += 1;
          if (steps > MAX_PUSHED_DAYS) {
            fatalError = `task "${task.text.trim()}" could not pass excluded days within ${MAX_PUSHED_DAYS} days`;
            return;
          }
        }
        day += DAY;
      }
      endMs = pushedEnd;
    }

    if (st.durationLabel === undefined) {
      const elapsed = endMs - st.startMs;
      let off = 0;
      if (excludes.size > 0 && elapsed <= MAX_PUSHED_DAYS * DAY) {
        for (let day = st.startMs; day < endMs; day += DAY) {
          if (isExcludedDay(day, fmt, includes, excludes, weekendStart)) off += Math.min(DAY, endMs - day);
        }
      }
      st.durationLabel = formatDuration(off < elapsed ? elapsed - off : elapsed);
    }

    st.endMs = endMs;
    st.barEndMs = barEndMs;
    st.processed = true;
    wake(i, waitEnd);
  };

  for (let i = 0; i < input.tasks.length; i += 1) compile(i);
  while (nextWave.length > 0 && fatalError === undefined) {
    const wave = nextWave;
    nextWave = [];
    if (wave.length > 1) wave.sort((a, b) => a - b);
    for (const i of wave) compile(i);
  }

  if (fatalError !== undefined) return { ok: false, reason: fatalError };

  const unresolved = input.tasks.filter((_, i) => !states[i]!.processed);
  if (unresolved.length > 0) {
    return {
      ok: false,
      reason: `circular or unresolved task dependencies involving "${unresolved[0]!.id}"`,
    };
  }

  return {
    ok: true,
    value: {
      tasks: states.map((st, index) => ({
        index,
        startMs: st.startMs!,
        endMs: st.endMs!,
        barEndMs: st.barEndMs!,
        durationLabel: st.durationLabel!,
        dependencies: st.deps,
      })),
      warnings,
    },
  };
};

/**
 * Computes contiguous excluded-day spans inside `[domainStartMs, domainEndMs]` for subtle timeline shading.
 * Skipped on very long timelines (> 180 days) where per-day shading becomes visual noise.
 */
export const computeExcludedSpans = (input: {
  readonly domainStartMs: number;
  readonly domainEndMs: number;
  readonly dateFormat: string;
  readonly includes: ReadonlyArray<string>;
  readonly excludes: ReadonlyArray<string>;
  readonly weekend: "friday" | "saturday";
}): ReadonlyArray<GanttExcludedSpan> => {
  if (input.excludes.length === 0) return [];
  if (input.domainEndMs - input.domainStartMs > MAX_EXCLUDED_SCAN_DAYS * DAY) return [];
  const fmt = input.dateFormat.trim() || "YYYY-MM-DD";
  const includes = new Set(input.includes.map((s) => s.trim()).filter((s) => s !== ""));
  const excludes = new Set(input.excludes.map((s) => s.trim().toLowerCase()).filter((s) => s !== ""));
  for (const s of input.excludes) {
    const trimmed = s.trim();
    if (trimmed !== "") excludes.add(trimmed);
  }
  const weekendStart = input.weekend === "friday" ? 5 : 6;
  const startDay = Math.floor(input.domainStartMs / DAY) * DAY;
  const spans: Array<GanttExcludedSpan> = [];
  let runStart: number | undefined;
  for (let d = startDay; d < input.domainEndMs; d += DAY) {
    if (isExcludedDay(d, fmt, includes, excludes, weekendStart)) {
      if (runStart === undefined) runStart = Math.max(d, input.domainStartMs);
    } else if (runStart !== undefined) {
      spans.push({ startMs: runStart, endMs: Math.min(d, input.domainEndMs) });
      runStart = undefined;
    }
  }
  if (runStart !== undefined) {
    spans.push({ startMs: runStart, endMs: input.domainEndMs });
  }
  return spans;
};

/**
 * Formats a UTC millisecond timestamp with a strftime `axisFormat` string (e.g. `%b %d`, `%Y-%m-%d`, `%H:%M`).
 */
export const formatAxisTick = (ms: number, axisFormat: string): string => {
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const dow = d.getUTCDay();
  const hours = d.getUTCHours();
  const hours12 = hours % 12 || 12;
  const minutes = d.getUTCMinutes();
  const seconds = d.getUTCSeconds();

  const dayOfYear = Math.floor((Date.UTC(year, month, day) - Date.UTC(year, 0, 1)) / DAY) + 1;
  const isoWeek = (): number => {
    const tmp = new Date(Date.UTC(year, month, day));
    tmp.setUTCDate(tmp.getUTCDate() + 4 - (tmp.getUTCDay() || 7));
    const yearStart = Date.UTC(tmp.getUTCFullYear(), 0, 1);
    return Math.ceil(((tmp.getTime() - yearStart) / DAY + 1) / 7);
  };

  return axisFormat.replace(/%([YymbBdeAaHIMSjUWVp%])/g, (_full, code: string) => {
    switch (code) {
      case "Y": return pad4(year);
      case "y": return pad2(year % 100);
      case "m": return pad2(month + 1);
      case "b": return MONTHS[month]!.slice(0, 3);
      case "B": return MONTHS[month]!;
      case "d": return pad2(day);
      case "e": return String(day);
      case "a": return WEEKDAYS[dow]!.slice(0, 3);
      case "A": return WEEKDAYS[dow]!;
      case "H": return pad2(hours);
      case "I": return pad2(hours12);
      case "M": return pad2(minutes);
      case "S": return pad2(seconds);
      case "p": return hours < 12 ? "AM" : "PM";
      case "j": return pad3(dayOfYear);
      case "W":
      case "U":
      case "V": return pad2(isoWeek());
      case "%": return "%";
      default: return `%${code}`;
    }
  });
};

type TickUnit = "millisecond" | "second" | "minute" | "hour" | "day" | "week" | "month" | "year";

const TICK_INTERVAL_RE = /^(\d+)\s*(millisecond|second|minute|hour|day|week|month|year|ms|s|m|h|d|w|M|y)s?$/i;

const parseTickInterval = (raw: string): { readonly count: number; readonly unit: TickUnit } | undefined => {
  const m = TICK_INTERVAL_RE.exec(raw.trim());
  if (m === null) return undefined;
  const count = Number.parseInt(m[1]!, 10);
  if (!(count >= 1)) return undefined;
  const u = m[2]!;
  const lower = u.toLowerCase();
  if (u === "M" || lower === "month") return { count, unit: "month" };
  if (lower === "millisecond" || lower === "ms") return { count, unit: "millisecond" };
  if (lower === "second" || lower === "s") return { count, unit: "second" };
  if (lower === "minute" || lower === "m") return { count, unit: "minute" };
  if (lower === "hour" || lower === "h") return { count, unit: "hour" };
  if (lower === "day" || lower === "d") return { count, unit: "day" };
  if (lower === "week" || lower === "w") return { count, unit: "week" };
  if (lower === "year" || lower === "y") return { count, unit: "year" };
  return undefined;
};

const floorToUnit = (ms: number, unit: TickUnit, weekStart: number): number => {
  const d = new Date(ms);
  switch (unit) {
    case "millisecond": return ms;
    case "second": return Math.floor(ms / SECOND) * SECOND;
    case "minute": return Math.floor(ms / MINUTE) * MINUTE;
    case "hour": return Math.floor(ms / HOUR) * HOUR;
    case "day": return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    case "week": {
      const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      const shift = (d.getUTCDay() + 7 - weekStart) % 7;
      return dayStart - shift * DAY;
    }
    case "month": return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    case "year": return Date.UTC(d.getUTCFullYear(), 0, 1);
  }
};

const stepUnit = (ms: number, unit: TickUnit, count: number): number => {
  const d = new Date(ms);
  switch (unit) {
    case "millisecond": return ms + count;
    case "second": return ms + count * SECOND;
    case "minute": return ms + count * MINUTE;
    case "hour": return ms + count * HOUR;
    case "day": return ms + count * DAY;
    case "week": return ms + count * WEEK;
    case "month": return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + count, 1);
    case "year": return Date.UTC(d.getUTCFullYear() + count, 0, 1);
  }
};

const chooseAutoStep = (spanMs: number): { readonly count: number; readonly unit: TickUnit; readonly defaultFormat: string } => {
  if (spanMs <= 2 * MINUTE) return { count: 15, unit: "second", defaultFormat: "%H:%M:%S" };
  if (spanMs <= 2 * HOUR) return { count: 15, unit: "minute", defaultFormat: "%H:%M" };
  if (spanMs <= 12 * HOUR) return { count: 1, unit: "hour", defaultFormat: "%H:%M" };
  if (spanMs < 2 * DAY) return { count: 4, unit: "hour", defaultFormat: "%H:%M" };
  if (spanMs <= 10 * DAY) return { count: 1, unit: "day", defaultFormat: "%b %d" };
  if (spanMs <= 21 * DAY) return { count: 2, unit: "day", defaultFormat: "%b %d" };
  if (spanMs <= 70 * DAY) return { count: 1, unit: "week", defaultFormat: "%b %d" };
  if (spanMs <= 160 * DAY) return { count: 2, unit: "week", defaultFormat: "%b %d" };
  if (spanMs <= 420 * DAY) return { count: 1, unit: "month", defaultFormat: "%b %Y" };
  if (spanMs <= 1100 * DAY) return { count: 3, unit: "month", defaultFormat: "%b %Y" };
  return { count: 1, unit: "year", defaultFormat: "%Y" };
};

/**
 * Generates clean, evenly spaced axis ticks and optional month/year super-headers across the time domain.
 */
export const buildAxis = (input: {
  readonly domainStartMs: number;
  readonly domainEndMs: number;
  readonly axisFormat?: string | undefined;
  readonly tickInterval?: string | undefined;
  readonly weekday?: string | undefined;
}): {
  readonly axisFormat: string;
  readonly ticks: ReadonlyArray<GanttTick>;
  readonly groupHeaders: ReadonlyArray<GanttGroupHeader>;
} => {
  const span = Math.max(0, input.domainEndMs - input.domainStartMs);
  const auto = chooseAutoStep(span);
  const custom = input.tickInterval !== undefined ? parseTickInterval(input.tickInterval) : undefined;
  const weekStart = WEEKDAY_INDEX[(input.weekday ?? "monday").toLowerCase()] ?? 1;
  const axisFormat = input.axisFormat?.trim() || auto.defaultFormat;

  const generate = (count: number, unit: TickUnit): Array<number> => {
    const out: Array<number> = [];
    let cur = floorToUnit(input.domainStartMs, unit, weekStart);
    let guard = 0;
    while (cur < input.domainStartMs && guard < 10_000) {
      cur = stepUnit(cur, unit, count);
      guard += 1;
    }
    while (cur <= input.domainEndMs && out.length <= MAX_TICKS) {
      out.push(cur);
      const next = stepUnit(cur, unit, count);
      if (next <= cur) break;
      cur = next;
    }
    return out;
  };

  let tickTimes = custom !== undefined ? generate(custom.count, custom.unit) : [];
  if (tickTimes.length === 0 || tickTimes.length > MAX_TICKS) {
    tickTimes = generate(auto.count, auto.unit);
  }
  if (tickTimes.length === 0) {
    tickTimes = [input.domainStartMs];
    if (input.domainEndMs > input.domainStartMs) tickTimes.push(input.domainEndMs);
  }

  const ticks: ReadonlyArray<GanttTick> = tickTimes.map((atMs) => ({
    atMs,
    label: formatAxisTick(atMs, axisFormat),
  }));

  // Build subtle month/year group headers when ticks are daily/weekly and don't already include the year.
  const groupHeaders: Array<GanttGroupHeader> = [];
  const showsYear = /%[Yy]/.test(axisFormat);
  if (span > 2 * DAY && span <= 420 * DAY && !showsYear) {
    let cur = Date.UTC(new Date(input.domainStartMs).getUTCFullYear(), new Date(input.domainStartMs).getUTCMonth(), 1);
    while (cur < input.domainEndMs && groupHeaders.length < 24) {
      const next = Date.UTC(new Date(cur).getUTCFullYear(), new Date(cur).getUTCMonth() + 1, 1);
      const segStart = Math.max(cur, input.domainStartMs);
      const segEnd = Math.min(next, input.domainEndMs);
      if (segEnd > segStart) {
        const d = new Date(cur);
        const label = `${MONTHS[d.getUTCMonth()]!.slice(0, 3).toUpperCase()} ${d.getUTCFullYear()}`;
        groupHeaders.push({ startMs: segStart, endMs: segEnd, label });
      }
      cur = next;
    }
  }

  return { axisFormat, ticks, groupHeaders };
};
