/**
 * Turns one tool's log into tokens and a cost. A log no adapter knows, or a model without a price,
 * costs `unknown`. Nothing is guessed. To support another tool, add an adapter to ADAPTERS.
 */
import { Effect, FileSystem, Option, Path, Result, Schema } from "effect";
import { skillFolder } from "./lib.ts";

const KINDS = ["input", "output", "cacheRead", "cacheWrite", "cacheWriteLong"] as const;
export type Kind = (typeof KINDS)[number];

/** What one model used. `input` is what no cache served. */
export interface Use extends Readonly<Record<Kind, number>> {
  readonly model: string | null;
  /** The largest prompt of one request, or null when the log doesn't say. */
  readonly maxPrompt: number | null;
  /** The tool's own figure, only where the tool says that it is the list price. */
  readonly listCost: number | null;
}

/** What an adapter finds in a log. */
interface Found {
  readonly uses: ReadonlyArray<Use>;
  readonly reply: string;
  /** Why the tool gave up, even if it exited 0. */
  readonly error: string | null;
  /** The tokens include the session this run resumed. */
  readonly fromStart: boolean;
  /** Tokens the log leaves out, in words. */
  readonly more?: string;
}

/** `usd` is null when nobody can say, and `why` has the reason. `floor`: it may have cost more. */
export interface Cost {
  readonly usd: number | null;
  readonly floor: boolean;
  readonly why?: string;
}

export interface LogReading extends Cost, Omit<Found, "fromStart"> {
  readonly tool: string | null;
}

type Event = Readonly<Record<string, unknown>>;
interface Adapter {
  readonly knows: (events: ReadonlyArray<Event>) => boolean;
  readonly read: (events: ReadonlyArray<Event>) => Result.Result<Found, Schema.SchemaError>;
}

const maybe = <S extends Schema.Constraint>(schema: S) => Schema.optional(Schema.NullOr(schema));
const Count = Schema.Finite;
const parseLine = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));
const parse = (text: string): ReadonlyArray<Event> => text.split("\n").flatMap((l) => Option.toArray(parseLine(l)));

/** Reads the events of one type. One in another shape fails, so that its tokens don't go missing. */
const each = <S extends Schema.ConstraintDecoder<unknown>>(events: ReadonlyArray<Event>, type: string, schema: S) =>
  Result.all(events.filter((e) => e["type"] === type).map((e) => Schema.decodeUnknownResult(schema)(e)));

const plus = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
const minus = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
const larger = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.max(a, b));
const byKind = (value: (kind: Kind) => number): Record<Kind, number> => ({
  input: value("input"), output: value("output"), cacheRead: value("cacheRead"), cacheWrite: value("cacheWrite"), cacheWriteLong: value("cacheWriteLong"),
});

/** One use per model. */
const byModel = (uses: ReadonlyArray<Use>): ReadonlyArray<Use> => {
  const sums = new Map<string | null, Use>();
  for (const use of uses) {
    const had = sums.get(use.model);
    sums.set(use.model, had === undefined ? use : { ...byKind((k) => had[k] + use[k]), model: use.model, maxPrompt: larger(had.maxPrompt, use.maxPrompt), listCost: plus(had.listCost, use.listCost) });
  }
  return [...sums.values()];
};

const ClaudeModels = Schema.Record(Schema.String, Schema.Struct({
  inputTokens: Count, outputTokens: Count, cacheReadInputTokens: Count, cacheCreationInputTokens: Count,
  cacheCreationEphemeral1hInputTokens: maybe(Count), canonicalModel: maybe(Schema.String), costBasis: maybe(Schema.String), costUSD: maybe(Count),
}));
const ClaudeResult = Schema.Struct({
  is_error: maybe(Schema.Boolean), subtype: maybe(Schema.String), result: maybe(Schema.String), errors: maybe(Schema.Array(Schema.String)),
  modelUsage: maybe(ClaudeModels), model_usage_since_last_result: maybe(ClaudeModels),
});
const ClaudeMessage = Schema.Struct({
  message: Schema.Struct({
    model: maybe(Schema.String),
    usage: maybe(Schema.Struct({ input_tokens: Count, cache_read_input_tokens: maybe(Count), cache_creation_input_tokens: maybe(Count) })),
  }),
});

const CodexTurn = Schema.Struct({ usage: Schema.Struct({ input_tokens: Count, cached_input_tokens: Count, cache_write_input_tokens: maybe(Count), output_tokens: Count }) });
const CodexFailure = Schema.Struct({ error: maybe(Schema.Struct({ message: maybe(Schema.String) })) });
const CodexItem = Schema.Struct({ item: Schema.Struct({ type: Schema.String, text: maybe(Schema.String) }) });

const PiMessage = Schema.Struct({
  message: Schema.Struct({
    role: Schema.String, provider: maybe(Schema.String), model: maybe(Schema.String), stopReason: maybe(Schema.String), errorMessage: maybe(Schema.String), content: Schema.Unknown,
    usage: maybe(Schema.Struct({ input: Count, output: Count, cacheRead: Count, cacheWrite: Count })),
  }),
});
const PiText = Schema.Struct({ type: Schema.Literal("text"), text: Schema.String });

const ADAPTERS: Readonly<Record<string, Adapter>> = {
  // claude -p … --output-format stream-json --verbose
  "claude-code": {
    knows: (ev) => ev.some((e) => (e["type"] === "result" && "modelUsage" in e) || (e["type"] === "system" && e["subtype"] === "init" && "session_id" in e)),
    read: (ev) => Result.gen(function* () {
      const results = yield* each(ev, "result", ClaudeResult);
      const last = results.at(-1);
      const prompts = new Map<string, number>();
      for (const { message: { model, usage } } of yield* each(ev, "assistant", ClaudeMessage)) {
        if (!usage || !model) continue;
        const prompt = usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
        prompts.set(model, Math.max(prompts.get(model) ?? 0, prompt));
      }
      // Older logs have only the totals of the whole session.
      const since = results.length > 0 && results.every((r) => r.model_usage_since_last_result);
      const totals = since ? results.map((r) => r.model_usage_since_last_result) : [last?.modelUsage];
      const uses = totals.flatMap((models) => Object.entries(models ?? {})).map(([name, u]): Use => {
        const model = u.canonicalModel ?? name.replace(/\[.*\]$/, "");
        const long = u.cacheCreationEphemeral1hInputTokens ?? 0;
        return {
          model, input: u.inputTokens, output: u.outputTokens, cacheRead: u.cacheReadInputTokens, cacheWrite: u.cacheCreationInputTokens - long, cacheWriteLong: long,
          maxPrompt: prompts.get(model) ?? null, listCost: u.costBasis === "list" ? (u.costUSD ?? null) : null,
        };
      });
      const error = last === undefined ? "the log has no result" : last.is_error ? (last.result ?? last.errors?.join("; ") ?? last.subtype ?? "it failed") : null;
      return { uses: byModel(uses), reply: last?.result ?? "", error, fromStart: !since };
    }),
  },
  // codex exec --json …            The log never names the model.
  codex: {
    knows: (ev) => ev.some((e) => e["type"] === "thread.started"),
    read: (ev) => Result.gen(function* () {
      const usage = (yield* each(ev, "turn.completed", CodexTurn)).at(-1)?.usage; // each one counts the whole thread
      const failed = (yield* each(ev, "turn.failed", CodexFailure)).at(-1);
      const items = (yield* each(ev, "item.completed", CodexItem)).map((e) => e.item);
      const written = usage?.cache_write_input_tokens ?? 0;
      return {
        uses: usage === undefined ? [] : [{
          model: null, input: usage.input_tokens - usage.cached_input_tokens - written, output: usage.output_tokens, cacheRead: usage.cached_input_tokens, cacheWrite: written, cacheWriteLong: 0,
          maxPrompt: null, listCost: null,
        }],
        reply: items.filter((i) => i.type === "agent_message").at(-1)?.text ?? "",
        error: failed !== undefined ? (failed.error?.message ?? "the turn failed") : usage === undefined ? "the log has no completed turn" : null,
        fromStart: true,
        ...(items.some((i) => i.type === "collab_tool_call") ? { more: "its subagents" } : {}),
      };
    }),
  },
  // pi -p --mode json …            Exits 0 even when the provider refused.
  pi: {
    knows: (ev) => ev.some((e) => e["type"] === "session" && "version" in e) && ev.some((e) => e["type"] === "agent_start"),
    read: (ev) => Result.gen(function* () {
      const said = (yield* each(ev, "message_end", PiMessage)).map((e) => e.message).filter((m) => m.role === "assistant");
      const uses = said.flatMap(({ provider, model, usage: u }): ReadonlyArray<Use> => (!u ? [] : [{
        model: `${provider}/${model}`, input: u.input, output: u.output, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite, cacheWriteLong: 0,
        maxPrompt: u.input + u.cacheRead + u.cacheWrite, listCost: null,
      }]));
      const last = said.at(-1);
      const bad = last === undefined || last.stopReason === "error" || last.stopReason === "aborted";
      const parts = Array.isArray(last?.content) ? last.content : [];
      const reply = parts.flatMap((part) => Option.toArray(Schema.decodeUnknownOption(PiText)(part))).map((part) => part.text).join("\n");
      return { uses: byModel(uses), reply, error: bad ? (last?.errorMessage ?? "the log has no reply") : null, fromStart: false };
    }),
  },
};

const Price = Schema.Struct({
  input: Schema.optionalKey(Count), output: Schema.optionalKey(Count), cacheRead: Schema.optionalKey(Count), cacheWrite: Schema.optionalKey(Count), cacheWriteLong: Schema.optionalKey(Count),
  upTo: Schema.optionalKey(Count),
});
const Prices = Schema.Struct({ checked: Schema.String, models: Schema.Record(Schema.String, Price) });
export type Prices = typeof Prices.Type;

export const loadPrices = Effect.fnUntraced(function* (file?: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(file ?? path.join(yield* skillFolder, "scripts", "prices.json"));
  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Prices))(text);
});

const unknown = (why: string): Cost => ({ usd: null, floor: false, why });

/** What one use cost at list prices. */
export const price = (use: Use, prices: Prices): Cost => {
  if (use.model === null) return unknown("the log names no model, and the side has no `model` file");
  const p = prices.models[use.model] ?? prices.models[use.model.split("/").at(-1) ?? ""];
  const prompt = use.input + use.cacheRead + use.cacheWrite + use.cacheWriteLong;
  const over = p?.upTo !== undefined && (use.maxPrompt ?? prompt) > p.upTo;
  const used = KINDS.filter((k) => use[k] > 0);
  const missing = used.filter((k) => p?.[k] === undefined);
  if (p !== undefined && !(over && use.maxPrompt !== null) && missing.length === 0) return { usd: used.reduce((sum, k) => sum + use[k] * (p[k] ?? 0), 0) / 1e6, floor: over };
  if (use.listCost !== null) return { usd: use.listCost, floor: false };
  if (p === undefined) return unknown(`no price for ${use.model}`);
  return unknown(over ? `a prompt of ${use.model} was over ${p.upTo} tokens, where the price is higher` : `no ${missing.join(" or ")} price for ${use.model}`);
};

export interface ReadOptions {
  readonly prices: Prices;
  /** The model the side was told to use. */
  readonly asked?: string | null;
  /** The log of the session it resumed. */
  readonly base?: string | null;
}

export const readLog = (text: string, { prices, asked = null, base = null }: ReadOptions): LogReading => {
  const events = parse(text);
  const [tool, adapter] = Object.entries(ADAPTERS).find(([, a]) => a.knows(events)) ?? [];
  if (tool === undefined || adapter === undefined) return { tool: null, uses: [], reply: text, error: null, ...unknown("no adapter for this log") };
  const read = adapter.read(events);
  if (Result.isFailure(read)) {
    const why = `the ${tool} log has a shape its adapter doesn't know: ${read.failure.message.replace(/\s+/g, " ")}`;
    return { tool, uses: [], reply: "", error: why, ...unknown(why) };
  }
  const { fromStart, ...found } = read.success;
  const before = base !== null && fromStart ? readLog(base, { asked, prices }).uses : [];
  const uses = found.uses.map((u): Use => {
    const use = { ...u, model: u.model ?? asked };
    const had = before.find((b) => b.model === use.model);
    return had === undefined ? use : { ...use, ...byKind((k) => use[k] - had[k]), listCost: minus(use.listCost, had.listCost) };
  });
  const costs = uses.map((u) => price(u, prices));
  const why = costs.length === 0 ? "the log has no token counts" : costs.find((c) => c.usd === null)?.why;
  return {
    ...found, tool, uses,
    usd: why === undefined ? costs.reduce((sum, c) => sum + (c.usd ?? 0), 0) : null,
    floor: found.more !== undefined || costs.some((c) => c.floor),
    ...(why === undefined ? {} : { why }),
  };
};
