// Sends measurements of the server over OTLP. See README.md.
import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import type { FlagMode } from 'zolvery/platform';
import { createTelemetry, type Span, type Telemetry } from 'zolvery/telemetry';
import { type App, defineFeature, TELEMETRY } from '../core/app';
import { BUDGET } from '../core/config';
import { clientOf, type Route } from '../core/http';
import { heldBytes, type Observed, type Observer } from '../core/observe';
import { FLAGS, FLAGS_SERVICE, type FlagName, type Flags } from '../flags/contract';
import { MATCHES, type MatchRecord } from '../matches/service';
import { TABLES } from '../tables/events';
import { buildOf, type TelemetryConfig, telemetryFrom } from './config';
import { ACTIONS, type KINDS, M, MODES, outcomeOf, UNMEASURED } from './metrics';

const B = BUDGET.telemetry;

/** The part of the server a request belongs to. */
function featureOf(r: Route | null): string {
  if (!r) return 'site';
  if (r.feature !== 'core') return r.feature;
  return r.path.startsWith('/api/') ? 'core' : 'files';
}

export function kindOf(
  r: Pick<MatchRecord, 'archived' | 'daily' | 'guest' | 'device' | 'ranked'>,
): (typeof KINDS)[number] {
  if (r.archived) return 'archive';
  if (r.daily) return r.guest ? 'guest_daily' : 'daily';
  if (r.device) return 'device';
  return r.ranked ? 'ranked' : 'casual';
}

const modeOf = (f: Flags, n: FlagName): FlagMode =>
  f.everyone(n) ? 'all' : f.anyone(n) ? 'some' : 'off';

function observe(app: App, t: Telemetry): Observer {
  /** The span of the request under way, or null inside one that isn't measured. */
  const within = new AsyncLocalStorage<Span | null>();
  const open = new WeakMap<Observed, Span>();
  const names = Object.keys(FLAGS) as FlagName[];
  let flags: Flags | undefined;
  /** Flags on for only some accounts, whose two sides are compared. */
  let split: FlagName[] = [];
  let sockets = 0;
  let inFlight = 0;
  let peak = 0;

  const fail = (feature: string, kind: (typeof M.errors.dims.kind)[number]) => {
    t.count(M.errors, { feature, kind });
    t.log(M.failed, { feature, kind });
  };

  app.onStart(() => {
    flags = app.services.find(FLAGS_SERVICE);
    const f = flags;
    if (f) {
      const sort = () => {
        split = names.filter((n) => modeOf(f, n) === 'some');
      };
      sort();
      f.onChange((flag) => {
        sort();
        t.log(M.flagChanged, { flag, mode: modeOf(f, flag) });
      });
    }
    app.services.find(MATCHES)?.onFinish(async (r) => t.count(M.matches, { kind: kindOf(r) }));
    app.services.find(TABLES)?.on((e) => {
      if (e.kind !== 'turn') t.count(M.tables, { event: e.kind, pace: e.table.pace });
    });
  });

  let loop = performance.eventLoopUtilization();
  let cpu = process.cpuUsage();
  let at = performance.now();
  t.before(() => {
    const now = performance.now();
    const used = process.cpuUsage(cpu);
    t.set(
      M.cpu,
      Math.round(((used.user + used.system) / 1000 / Math.max(1, now - at)) * 1000) / 1000,
    );
    cpu = process.cpuUsage();
    at = now;
    t.set(M.busy, Math.round(performance.eventLoopUtilization(loop).utilization * 1000) / 1000);
    loop = performance.eventLoopUtilization();
    t.set(M.memory, heldBytes());
    t.set(M.heap, process.memoryUsage().heapUsed);
    t.set(M.sockets, sockets);
    t.set(M.inFlight, peak);
    peak = inFlight;
    t.set(M.rulesQueue, app.rules.stats().waiting);
    if (flags)
      for (const flag of names) t.set(M.flagMode, MODES.indexOf(modeOf(flags, flag)), { flag });
  });

  return {
    request(o, work) {
      const { route } = o;
      if (UNMEASURED.has(route.feature)) return within.run(null, work);
      peak = Math.max(peak, ++inFlight);
      const span = t.start(M.requestTime, {
        name: `${route.method} ${route.path}`,
        kind: 'server',
        since: o.since,
        labels: { feature: featureOf(route) },
        // Requests from the phone apps only ever add to totals.
        trace: clientOf(o.req).platform === 'web',
      });
      open.set(o, span);
      return span.kept ? within.run(span, work) : work();
    },
    end(o, status) {
      const feature = featureOf(o.route);
      if (UNMEASURED.has(feature)) return;
      const outcome = outcomeOf(status);
      const detail = { 'http.response.status_code': status };
      const failed = outcome === 'failed';
      const span = open.get(o);
      if (span) {
        inFlight--;
        span.end({ failed, detail });
      } else t.record(M.requestTime, performance.now() - o.since, { feature });
      t.count(M.requests, { feature, outcome });
      if (o.fault) fail(feature, o.fault);
      else if (!o.fault && failed) fail(feature, status === 503 ? 'busy' : 'unexpected');
      if (!o.route) return;
      const action = ACTIONS[`${o.route.method} ${o.route.path}`];
      if (action && outcome === 'ok') t.count(M.actions, { action });
      if (flags && split.length && o.actor) {
        const who = flags.subject(o.actor, o.req);
        const ms = performance.now() - o.since;
        for (const flag of split) {
          const state = flags.on(flag, who) ? 'on' : 'off';
          t.count(M.flagRequests, { flag, state, outcome });
          t.record(M.flagTime, ms, { flag, state });
        }
      }
    },
    turnedAway(why) {
      t.count(M.turnedAway, { why });
      if (why === 'busy') t.log(M.overloaded);
    },
    opened() {
      sockets++;
      return () => void sockets--;
    },
    async job(feature, work) {
      if (UNMEASURED.has(feature)) return work();
      const began = performance.now();
      try {
        await work();
      } catch (e) {
        fail(feature, 'job');
        t.start(M.jobTime, { name: `job ${feature}`, since: began, labels: { feature } }).end({
          failed: true,
        });
        throw e;
      }
      t.record(M.jobTime, performance.now() - began, { feature });
    },
    rules() {
      const span = within.getStore();
      if (span === null) return undefined;
      return ({ since, waited, ran, behind, failed }) => {
        const lane = behind ? 'behind' : 'live';
        t.record(M.rulesWait, waited, { lane });
        if (failed !== 'busy') t.record(M.rulesRun, ran, { lane });
        t.count(M.rulesRuns, { outcome: failed ?? 'ok' });
        span?.part('rules', since, waited + ran, {
          failed: !!failed,
          detail: {
            'rules.wait_ms': Math.round(waited),
            ...(failed ? { 'error.type': failed } : {}),
          },
        });
      };
    },
  };
}

/** Builds the feature. Tests pass their own destination. */
export const telemetryFeature = (given?: Partial<TelemetryConfig>) =>
  defineFeature({
    name: 'telemetry',
    async setup(app) {
      const config = given?.to
        ? { posthog: false, sample: 1, release: null, ...given, to: given.to }
        : telemetryFrom(app.config);
      if (!config) return;
      const t = createTelemetry({
        service: 'zolvery-server',
        release: config.release ?? (await buildOf(app.config.distDir)),
        environment: app.config.dev ? 'development' : 'production',
        to: config.to,
        sample: config.sample,
        limits: B.limits,
        onError: (e) =>
          console.warn(`Telemetry: ${e instanceof Error ? e.message : 'export failed'}`),
      });
      app.services.provide(TELEMETRY, t);
      app.observer = observe(app, t);
      app.onStart(() => t.log(M.started));
      app.every(B.everyMs, t.flush);
      app.onClose(async () => {
        app.observer = null;
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([
          t.flush(),
          new Promise((r) => {
            timer = setTimeout(r, B.closeMs);
          }),
        ]);
        clearTimeout(timer);
        t.stop();
      });
    },
  });

export default telemetryFeature();
