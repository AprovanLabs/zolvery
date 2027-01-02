// Everything the server measures. See README.md.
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

/** Things players do, by the route that does them. Counted when the request succeeds. */
export const ACTIONS: Record<string, string> = {
  'GET /api/auth/signin': 'signin.started',
  'POST /api/auth/signout': 'signout',
  'POST /api/matches': 'match.opened',
  'POST /api/matches/:id/moves': 'match.moved',
  'POST /api/matches/:id/replay': 'match.replayed',
  'POST /api/games/:slug/archive/:day': 'archive.opened',
  'POST /api/tables': 'table.opened',
  'POST /api/tables/guest': 'table.opened_as_guest',
  'POST /api/tables/:id/join': 'table.joined',
  'POST /api/tables/:id/guest': 'table.joined_as_guest',
  'POST /api/tables/:id/invite': 'table.invited',
  'POST /api/tables/:id/rematch': 'table.rematch',
  'POST /api/tables/:id/forfeit': 'table.forfeited',
  'POST /api/matchmaking': 'matchmaking.searched',
  'POST /api/matchmaking/answer': 'matchmaking.answered',
  'POST /api/matchmaking/leave': 'matchmaking.left',
  'POST /api/friends/:id/ask': 'friend.asked',
  'POST /api/friends/:id/accept': 'friend.accepted',
  'POST /api/favorites/:slug': 'favorite.changed',
  'POST /api/games/:slug/rating': 'game.rated',
  'POST /api/games/:slug/feedback': 'feedback.sent',
  'POST /api/entries/:link/like': 'entry.liked',
  'POST /api/entries/:link/answer': 'entry.answered',
  'POST /api/notifications': 'notifications.on',
  'POST /api/notifications/off': 'notifications.off',
  'POST /api/voice': 'voice.switched',
  'POST /api/voice/decide': 'voice.command',
  'POST /api/maker/games': 'maker.created',
  'POST /api/remix/:slug': 'maker.remixed',
  'POST /api/maker/games/:id/check': 'maker.checked',
  'POST /api/maker/games/:id/publish': 'maker.published',
  'POST /api/assist/games': 'assist.created',
  'POST /api/assist/games/:id': 'assist.changed',
  'POST /api/assist/jobs/:job/accept': 'assist.accepted',
  'POST /api/billing/checkout': 'billing.checkout',
};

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
