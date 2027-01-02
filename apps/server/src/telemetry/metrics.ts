// Everything the server measures. See README.md.
import { ACTIONS } from 'zolvery/platform';
import { counter, duration, gauge, NAMED, signal } from 'zolvery/telemetry';
import { FAULTS } from '../core/observe';

/**
 * Features whose requests and jobs are never measured. The privacy page promises that
 * widget games aren't counted, consent covers minors, and stats carries what devices report.
 */
export const UNMEASURED: ReadonlySet<string> = new Set([
  'widgets',
  'widgetkeys',
  'widgetpush',
  'consent',
  'stats',
]);

export { ACTIONS };

export const OUTCOMES = ['ok', 'refused', 'limited', 'failed'] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const outcomeOf = (status: number): Outcome =>
  status >= 500 ? 'failed' : status === 429 ? 'limited' : status >= 400 ? 'refused' : 'ok';

export const KINDS = ['daily', 'guest_daily', 'archive', 'ranked', 'casual', 'device'] as const;
export const HAPPENINGS = ['joined', 'invited', 'started', 'over', 'rematch', 'missed'] as const;
export const RUNS = ['ok', 'budget', 'memory', 'size', 'program', 'thrown', 'engine', 'busy'];
export const MODES = ['off', 'some', 'all'] as const;

export const M = {
  requests: counter('zolvery.requests', { feature: NAMED, outcome: OUTCOMES }),
  requestTime: duration('zolvery.request.duration', { feature: NAMED }),
  turnedAway: counter('zolvery.requests.turned_away', { why: ['busy', 'limited'] }),
  actions: counter('zolvery.actions', { action: Object.values(ACTIONS) }),
  errors: counter('zolvery.errors', { feature: NAMED, kind: [...FAULTS, 'job'] }),

  matches: counter('zolvery.matches.finished', { kind: KINDS }),
  tables: counter('zolvery.tables.events', { event: HAPPENINGS, pace: ['live', 'unhurried'] }),

  rulesWait: duration('zolvery.rules.wait', { lane: ['live', 'behind'] }),
  rulesRun: duration('zolvery.rules.duration', { lane: ['live', 'behind'] }),
  rulesRuns: counter('zolvery.rules.runs', { outcome: RUNS }),
  rulesQueue: gauge('zolvery.rules.queue'),
  jobTime: duration('zolvery.job.duration', { feature: NAMED }),

  /** 0 off, 1 on for some accounts, 2 on for everyone. */
  flagMode: gauge('zolvery.flag.mode', { flag: NAMED }),
  flagRequests: counter('zolvery.flag.requests', {
    flag: NAMED,
    state: ['on', 'off'],
    outcome: OUTCOMES,
  }),
  flagTime: duration('zolvery.flag.duration', { flag: NAMED, state: ['on', 'off'] }),

  memory: gauge('zolvery.server.memory', {}, 'By'),
  heap: gauge('zolvery.server.heap', {}, 'By'),
  /** CPU used, where 1 is one core. */
  cpu: gauge('zolvery.server.cpu'),
  /** Share of the time the event loop was busy. */
  busy: gauge('zolvery.server.loop_busy'),
  sockets: gauge('zolvery.server.sockets'),
  /** Most requests handled at once in the interval. */
  inFlight: gauge('zolvery.server.in_flight'),

  started: signal('server.started', 'info'),
  failed: signal('server.error', 'error', { feature: NAMED, kind: [...FAULTS, 'job'] }),
  overloaded: signal('server.overloaded', 'warn'),
  flagChanged: signal('flag.changed', 'info', { flag: NAMED, mode: MODES }),
};
