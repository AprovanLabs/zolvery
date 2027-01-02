// One way to measure Zolvery on the server and in browsers. Measurements are declared
// ahead, summed in memory, and sent now and then as OTLP.
// See apps/server/src/telemetry/README.md.
import {
  type OtlpKeyValue,
  type OtlpLogRecord,
  type OtlpMetric,
  type OtlpSpan,
  type TelemetryClient,
  TelemetryError,
  type TelemetryExportArgs,
  type TelemetryExportResult,
  validateExportArgs,
} from '@utdk/telemetry';
import { DEFAULT_HISTOGRAM_BOUNDS, newSpanId, newTraceId } from '@utdk/telemetry/sdk';

export type { TelemetryClient, TelemetryExportArgs };

/** What a value outside its dimension's list, or past a limit on series, is counted as. */
export const OTHER = 'other';

/**
 * A dimension whose values are names written in code, such as features or routes.
 * Never use it for anything a person typed or an id.
 */
export const NAMED = Symbol('named');
const NAME = /^[\w./:{} -]{1,80}$/;

type Dimension = readonly string[] | typeof NAMED;
type Dimensions = Record<string, Dimension>;
type None = Record<never, never>;
export type Labels<D extends Dimensions> = {
  [K in keyof D]: D[K] extends readonly (infer V)[] ? V | typeof OTHER : string;
};

interface Declared<K extends string, D extends Dimensions> {
  kind: K;
  name: string;
  unit: string;
  dims: D;
  bounds: readonly number[];
}
export type Counter<D extends Dimensions = None> = Declared<'counter', D>;
export type Gauge<D extends Dimensions = None> = Declared<'gauge', D>;
export type Histogram<D extends Dimensions = None> = Declared<'histogram', D>;
/** Something that happens, told as one log line per interval with how often. */
export type Signal<D extends Dimensions = None> = Declared<'signal', D> & { level: Level };
export type Level = 'info' | 'warn' | 'error';

const declare = <K extends string, D extends Dimensions>(
  kind: K,
  name: string,
  dims: D | undefined,
  unit = '1',
  bounds: readonly number[] = [],
): Declared<K, D> => ({ kind, name, unit, dims: dims ?? ({} as D), bounds });

/** How often something happened. */
export const counter = <const D extends Dimensions = None>(name: string, dims?: D) =>
  declare('counter', name, dims);
/** How much of something there is now. */
export const gauge = <const D extends Dimensions = None>(name: string, dims?: D, unit = '1') =>
  declare('gauge', name, dims, unit);
/** How long something took, in milliseconds. */
export const duration = <const D extends Dimensions = None>(
  name: string,
  dims?: D,
  bounds: readonly number[] = DEFAULT_HISTOGRAM_BOUNDS,
) => declare('histogram', name, dims, 'ms', bounds);
export const signal = <const D extends Dimensions = None>(
  name: string,
  level: Level,
  dims?: D,
): Signal<D> => ({ ...declare('signal', name, dims), level });

type Given<D extends Dimensions> = keyof D extends never ? [labels?: Labels<D>] : [Labels<D>];

/** Extra facts for a span alone, which costs no series. Same rule as `NAMED`. */
export type Detail = Record<string, string | number | boolean>;

/** One piece of work being timed. */
export interface Span {
  /** True when this one will be kept as a span. */
  readonly kept: boolean;
  /** Times a part of this work. */
  child(name: string, detail?: Detail): Span;
  /** Adds a finished part of this work. `since` is from `performance.now()`. */
  part(name: string, since: number, ms: number, o?: { failed?: boolean; detail?: Detail }): void;
  /** Ends the work. `failed` marks it as an error. */
  end(o?: { failed?: boolean; detail?: Detail }): void;
}

export interface Timing<D extends Dimensions> {
  /** What the span is called. Defaults to the metric's name. */
  name?: string;
  kind?: 'server' | 'client' | 'internal';
  /** When it began, from `performance.now()`. */
  since?: number;
  /** False keeps this one out of traces. It still counts in the metric. */
  trace?: boolean;
  labels?: Labels<D>;
}

export interface Telemetry {
  readonly on: boolean;
  count<D extends Dimensions>(c: Counter<D>, ...labels: Given<D>): void;
  add<D extends Dimensions>(c: Counter<D>, n: number, ...labels: Given<D>): void;
  set<D extends Dimensions>(g: Gauge<D>, value: number, ...labels: Given<D>): void;
  record<D extends Dimensions>(h: Histogram<D>, ms: number, ...labels: Given<D>): void;
  /** Tells of something that happened. Repeats within an interval are summed. */
  log<D extends Dimensions>(s: Signal<D>, ...labels: Given<D>): void;
  /**
   * Starts timing work. Every run goes into `h`; a sample, and failures, are also kept
   * as spans. Labels given to `end` replace those given here.
   */
  start<D extends Dimensions>(h: Histogram<D>, o?: Timing<D>): Timed<D>;
  /** Times `work` and marks it failed when it throws. */
  time<D extends Dimensions, T>(h: Histogram<D>, o: Timing<D>, work: () => Promise<T>): Promise<T>;
  /** Calls `fn` before each export, to set gauges. */
  before(fn: () => void): void;
  /** Sends what was gathered. Never rejects. */
  flush(): Promise<void>;
  /** Forgets what was gathered and stops gathering until `resume`. */
  stop(): void;
  resume(): void;
}

export interface Timed<D extends Dimensions> extends Span {
  end(o?: { failed?: boolean; detail?: Detail; labels?: Labels<D> }): void;
}

export interface Limits {
  /** Series one metric keeps in an interval. */
  series: number;
  /** Series all metrics keep in an interval. */
  total: number;
  /** Spans kept in an interval. */
  spans: number;
  /** Of those, how many are held back for failures. */
  failures: number;
  /** Spans in one trace. */
  perTrace: number;
  /** Distinct log lines in an interval. */
  logs: number;
}

export interface Options {
  /** `service.name`. */
  service: string;
  /** `service.version`. */
  release?: string | null;
  environment?: string;
  /** More facts about the sender. Each distinct set makes new series. */
  resource?: Detail;
  to: TelemetryClient;
  /** Share of traces kept, from 0 to 1. Metrics always count everything. */
  sample: number;
  limits: Limits;
  /** Hears why an export failed, once until one succeeds again. */
  onError?: (e: unknown) => void;
  random?: () => number;
  now?: () => number;
}

const NOTHING: Timed<any> = {
  kept: false,
  child: () => NOTHING,
  part() {},
  end() {},
};

/** Telemetry that measures nothing. */
export const SILENT: Telemetry = {
  on: false,
  count() {},
  add() {},
  set() {},
  record() {},
  log() {},
  start: () => NOTHING,
  time: (_, __, work) => work(),
  before() {},
  flush: async () => {},
  stop() {},
  resume() {},
};

const nanos = (ms: number) => `${Math.round(ms * 1000)}000`;

function attributes(of: Detail): OtlpKeyValue[] {
  return Object.entries(of).map(([key, v]) => ({
    key,
    value:
      typeof v === 'string'
        ? { stringValue: v }
        : typeof v === 'boolean'
          ? { boolValue: v }
          : Number.isInteger(v)
            ? { intValue: String(v) }
            : { doubleValue: v },
  }));
}

const named = (v: unknown) => (typeof v === 'string' && NAME.test(v) ? v : OTHER);

function clean(dims: Dimensions, labels: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k in dims) {
    const d = dims[k];
    const v = labels[k];
    out[k] = d === NAMED ? named(v) : d.includes(v) ? v : OTHER;
  }
  return out;
}
const tidy = (d: Detail = {}): Detail =>
  Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === 'string' ? named(v) : v]));
const keyOf = (l: Record<string, string>) => Object.values(l).join('\u0000');
const others = (dims: Dimensions) => Object.fromEntries(Object.keys(dims).map((k) => [k, OTHER]));

const SEVERITY: Record<Level, [number, string]> = {
  info: [9, 'INFO'],
  warn: [13, 'WARN'],
  error: [17, 'ERROR'],
};
const KIND = { internal: 1, server: 2, client: 3 } as const;

interface Point {
  labels: Record<string, string>;
  value: number;
  count: number;
  buckets?: number[];
}
interface Series {
  of: Declared<string, Dimensions>;
  points: Map<string, Point>;
}
interface Trace {
  id: string;
  spans: OtlpSpan[];
}

export function createTelemetry(o: Options): Telemetry {
  const { limits, random = Math.random, now = Date.now } = o;
  const resource = {
    attributes: attributes({
      ...o.resource,
      'service.name': o.service,
      ...(o.release ? { 'service.version': o.release } : {}),
      'deployment.environment': o.environment ?? 'production',
    }),
  };
  const scope = { name: 'zolvery' };
  const hooks: (() => void)[] = [];
  let live = true;
  /** Changes on `stop`, so work begun before is forgotten. */
  let era = 0;
  let since = now();
  let series = new Map<string, Series>();
  let total = 0;
  let spans: OtlpSpan[] = [];
  let logs = new Map<string, { of: Signal<any>; labels: Record<string, string>; n: number }>();
  let sending: Promise<void> | null = null;
  let failing = false;
  let dropped = 0;

  const wall = (at: number) => now() - (performance.now() - at);

  function point(of: Declared<string, Dimensions>, given?: Record<string, string>): Point | null {
    if (!live) return null;
    let s = series.get(of.name);
    if (!s) {
      s = { of, points: new Map() };
      series.set(of.name, s);
    }
    let labels = clean(of.dims, given);
    let key = keyOf(labels);
    let p = s.points.get(key);
    if (p) return p;
    if (s.points.size >= limits.series || total >= limits.total) {
      labels = others(of.dims);
      key = keyOf(labels);
      p = s.points.get(key);
      if (p) return p;
    }
    p = { labels, value: 0, count: 0 };
    if (of.kind === 'histogram') p.buckets = new Array(of.bounds.length + 1).fill(0);
    s.points.set(key, p);
    total++;
    return p;
  }

  const add = (c: Counter<any>, n: number, labels?: any) => {
    if (!(n > 0) || !Number.isFinite(n)) return;
    const p = point(c, labels);
    if (p) p.value += n;
  };
  const record = (h: Histogram<any>, ms: number, labels?: any) => {
    if (!Number.isFinite(ms)) return;
    const p = point(h, labels);
    if (!p) return;
    const v = Math.max(0, ms);
    let i = 0;
    while (i < h.bounds.length && v > h.bounds[i]) i++;
    p.buckets![i]++;
    p.count++;
    p.value += v;
  };

  const room = (failed: boolean) =>
    limits.spans - spans.length - (failed ? 0 : limits.failures) > 0;

  function span(
    trace: Trace | null,
    name: string,
    kind: 1 | 2 | 3,
    began: number,
    parent?: string,
  ) {
    const id = trace ? newSpanId() : '';
    const mine = era;
    let done = false;
    const full = () => !trace || done || trace.spans.length >= limits.perTrace - 1;
    const child = (n: string, detail?: Detail): Span => {
      if (full()) return NOTHING;
      const c = span(trace, n, KIND.internal, performance.now(), id);
      return {
        kept: true,
        child: c.child,
        part: c.part,
        end: (e = {}) => void c.end({ ...e, detail: { ...detail, ...e.detail } }),
      };
    };
    const part: Span['part'] = (n, at, ms, e = {}) => {
      if (!full()) span(trace, n, KIND.internal, at, id).end(e, ms);
    };
    const end = (e: { failed?: boolean; detail?: Detail }, took?: number) => {
      if (done || mine !== era) return null;
      done = true;
      const ms = Math.max(0, took ?? performance.now() - began);
      const into = trace ?? (e.failed && !parent ? { id: newTraceId(), spans: [] } : null);
      if (into && into.spans.length < limits.perTrace) {
        const at = wall(began);
        const attrs = attributes(tidy(e.detail));
        into.spans.push({
          traceId: into.id,
          spanId: id || newSpanId(),
          ...(parent ? { parentSpanId: parent } : {}),
          name: named(name),
          kind,
          startTimeUnixNano: nanos(at),
          endTimeUnixNano: nanos(at + ms),
          ...(attrs.length ? { attributes: attrs } : {}),
          status: { code: e.failed ? 2 : 1 },
        });
      }
      return { ms, into };
    };
    return { child, part, end };
  }

  function start<D extends Dimensions>(h: Histogram<D>, t: Timing<D> = {}): Timed<D> {
    if (!live) return NOTHING;
    const began = t.since ?? performance.now();
    const may = t.trace !== false && limits.spans > 0;
    const picked = may && o.sample > 0 && random() < o.sample && room(false);
    const trace = picked ? { id: newTraceId(), spans: [] } : null;
    const s = span(trace, t.name ?? h.name, KIND[t.kind ?? 'internal'], began);
    return {
      kept: picked,
      child: s.child,
      part: s.part,
      end(e = {}) {
        const labels = e.labels ?? t.labels;
        const failed = !!e.failed && may;
        const r = s.end({
          failed,
          detail: trace || failed ? { ...clean(h.dims, labels as any), ...e.detail } : undefined,
        });
        if (!r) return;
        record(h, r.ms, labels);
        if (!r.into) return;
        if (room(failed)) {
          // The root ends last, so cutting from the front keeps it.
          const cut = Math.max(0, spans.length + r.into.spans.length - limits.spans);
          spans.push(...r.into.spans.slice(cut));
          dropped += cut;
        } else dropped += r.into.spans.length;
      },
    };
  }

  function gather(): TelemetryExportArgs | null {
    for (const fn of hooks) {
      try {
        fn();
      } catch {}
    }
    if (dropped) add(DROPPED, dropped);
    dropped = 0;
    const at = now();
    const time = { startTimeUnixNano: nanos(since), timeUnixNano: nanos(at) };
    since = at;
    const metrics: OtlpMetric[] = [];
    for (const { of, points } of series.values()) {
      if (!points.size) continue;
      const head = { name: of.name, unit: of.unit };
      const all = [...points.values()];
      const attrs = (p: Point) =>
        Object.keys(p.labels).length ? { attributes: attributes(p.labels) } : {};
      const number = (v: number) => (Number.isInteger(v) ? { asInt: String(v) } : { asDouble: v });
      if (of.kind === 'counter')
        metrics.push({
          ...head,
          sum: {
            aggregationTemporality: 1,
            isMonotonic: true,
            dataPoints: all.map((p) => ({ ...time, ...number(p.value), ...attrs(p) })),
          },
        });
      else if (of.kind === 'gauge')
        metrics.push({
          ...head,
          gauge: {
            dataPoints: all.map((p) => ({
              timeUnixNano: time.timeUnixNano,
              ...number(p.value),
              ...attrs(p),
            })),
          },
        });
      else
        metrics.push({
          ...head,
          histogram: {
            aggregationTemporality: 1,
            dataPoints: all.map((p) => ({
              ...time,
              count: String(p.count),
              sum: Math.round(p.value * 100) / 100,
              bucketCounts: p.buckets!.map(String),
              explicitBounds: [...of.bounds],
              ...attrs(p),
            })),
          },
        });
    }
    const logRecords: OtlpLogRecord[] = [...logs.values()].map(({ of, labels, n }) => ({
      timeUnixNano: time.timeUnixNano,
      severityNumber: SEVERITY[of.level][0],
      severityText: SEVERITY[of.level][1],
      body: { stringValue: of.name },
      attributes: attributes({ ...labels, signal: of.name, value: n }),
    }));
    const out: TelemetryExportArgs = {};
    if (metrics.length) out.resourceMetrics = [{ resource, scopeMetrics: [{ scope, metrics }] }];
    if (spans.length) out.resourceSpans = [{ resource, scopeSpans: [{ scope, spans }] }];
    if (logRecords.length) out.resourceLogs = [{ resource, scopeLogs: [{ scope, logRecords }] }];
    forget();
    return Object.keys(out).length ? out : null;
  }

  function forget() {
    series = new Map();
    total = 0;
    spans = [];
    logs = new Map();
  }

  return {
    get on() {
      return live;
    },
    count: (c, ...[l]) => add(c, 1, l),
    add: (c, n, ...[l]) => add(c, n, l),
    set(g, v, ...[l]) {
      if (!Number.isFinite(v)) return;
      const p = point(g, l as any);
      if (p) p.value = v;
    },
    record: (h, ms, ...[l]) => record(h, ms, l),
    log(s, ...[l]) {
      if (!live || limits.logs <= 0) return;
      let labels = clean(s.dims, l as any);
      let key = `${s.name}\u0000${keyOf(labels)}`;
      if (!logs.has(key) && logs.size >= limits.logs) {
        labels = others(s.dims);
        key = `${s.name}\u0000${keyOf(labels)}`;
      }
      const had = logs.get(key);
      if (had) had.n++;
      else logs.set(key, { of: s, labels, n: 1 });
    },
    start,
    async time(h, t, work) {
      if (!live) return work();
      const s = start(h, t);
      try {
        const r = await work();
        s.end();
        return r;
      } catch (e) {
        s.end({ failed: true });
        throw e;
      }
    },
    before: (fn) => void hooks.push(fn),
    flush() {
      if (!live) return Promise.resolve();
      if (sending) return sending;
      const batch = gather();
      if (!batch) return Promise.resolve();
      // A batch that fails is dropped. Holding it would grow without bound in an outage.
      sending = Promise.resolve()
        .then(() => o.to.export(batch))
        .then(
          () => {
            failing = false;
          },
          (e) => {
            if (!failing) o.onError?.(e);
            failing = true;
          },
        )
        .finally(() => {
          sending = null;
        });
      return sending;
    },
    stop() {
      live = false;
      era++;
      dropped = 0;
      forget();
    },
    resume() {
      if (live) return;
      live = true;
      since = now();
    },
  };
}

const DROPPED = counter('zolvery.telemetry.dropped');

const PARTS = [
  ['resourceMetrics', 'metrics'],
  ['resourceSpans', 'traces'],
  ['resourceLogs', 'logs'],
] as const;

function countOf(a: TelemetryExportArgs): TelemetryExportResult['accepted'] {
  return {
    spans: a.resourceSpans?.[0]?.scopeSpans[0]?.spans.length ?? 0,
    logs: a.resourceLogs?.[0]?.scopeLogs[0]?.logRecords.length ?? 0,
    metrics: (a.resourceMetrics?.[0]?.scopeMetrics[0]?.metrics ?? []).reduce(
      (n, m) => n + (m.sum ?? m.gauge ?? m.histogram)!.dataPoints.length,
      0,
    ),
  };
}

/**
 * Sends OTLP/HTTP JSON to `<base>/v1/metrics`, `/v1/traces`, and `/v1/logs`.
 * PostHog's base is `<host>/i`.
 */
export function otlp({
  base,
  headers = {},
  timeoutMs = 5000,
  fetcher = (u, i) => fetch(u, i),
  init = {},
}: {
  base: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  init?: RequestInit;
}): TelemetryClient {
  return {
    async export(args) {
      validateExportArgs(args);
      const sent = await Promise.allSettled(
        PARTS.filter(([k]) => args[k]?.length).map(async ([k, path]) => {
          const res = await fetcher(`${base}/v1/${path}`, {
            ...init,
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(timeoutMs),
            headers: { 'content-type': 'application/json', ...headers },
            body: JSON.stringify({ [k]: args[k] }),
          });
          await res.body?.cancel();
          if (!res.ok) throw new TelemetryError(`${path}: answered ${res.status}`, res.status);
        }),
      );
      const bad = sent.find((s) => s.status === 'rejected');
      if (bad) throw bad.reason;
      return { accepted: countOf(args) };
    },
  };
}

/** OTLP to PostHog, with its write-only project token. */
export const posthogOtlp = (
  host: string,
  token: string,
  more: Omit<Parameters<typeof otlp>[0], 'base' | 'headers'> = {},
) => otlp({ ...more, base: `${host}/i`, headers: { authorization: `Bearer ${token}` } });
