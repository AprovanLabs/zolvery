// What product analytics says about players and their play, the same in browsers and on
// the server. See apps/server/src/insights/README.md.
import type { Result, Seat, Strength } from '../api';
import { teamOf, winningTeam } from '../runtime/teams';
import { isPaidPlan } from './billing';
import { type Actor, hasAccount } from './can';
import { BOT_STRENGTHS, type TablePace } from './tables';

/** One property of an analytics event. */
export type Trait = string | number | boolean | string[];
export type Traits = Record<string, Trait>;

/** Things players do, by the route that does them. Counted when the request succeeds. */
export const ACTIONS: Record<string, string> = {
  'GET /api/auth/signin': 'signin.started',
  'POST /api/auth/signout': 'signout',
  'POST /api/matches': 'match.opened',
  'POST /api/matches/:id/moves': 'match.moved',
  'POST /api/matches/:id/begin': 'match.begun',
  'POST /api/matches/:id/replay': 'match.replayed',
  'POST /api/matches/:id/close': 'match.discarded',
  'POST /api/games/:slug/archive/:day': 'archive.opened',
  'POST /api/tables': 'table.opened',
  'POST /api/tables/guest': 'table.opened_as_guest',
  'POST /api/tables/:id/join': 'table.joined',
  'POST /api/tables/:id/guest': 'table.joined_as_guest',
  'POST /api/tables/:id/invite': 'table.invited',
  'POST /api/tables/:id/rematch': 'table.rematch',
  'POST /api/tables/:id/forfeit': 'table.forfeited',
  'POST /api/tables/:id/start': 'table.started',
  'POST /api/tables/:id/leave': 'table.left',
  'POST /api/tables/:id/claim': 'table.claimed',
  'POST /api/table-invites/:id/decline': 'table.declined',
  'POST /api/matchmaking': 'matchmaking.searched',
  'POST /api/matchmaking/answer': 'matchmaking.answered',
  'POST /api/matchmaking/leave': 'matchmaking.left',
  'POST /api/friends/:id/ask': 'friend.asked',
  'POST /api/friends/:id/accept': 'friend.accepted',
  'POST /api/favorites/:slug': 'favorite.changed',
  'POST /api/games/:slug/rating': 'game.rated',
  'POST /api/games/:slug/rating/dismiss': 'game.rating_skipped',
  'POST /api/games/:slug/boards/:board/entries/:entry': 'entry.voted',
  'POST /api/games/:slug/feedback': 'feedback.sent',
  'POST /api/entries/:link/like': 'entry.liked',
  'POST /api/entries/:link/answer': 'entry.answered',
  'POST /api/entries/:link/arrive': 'entry.arrived',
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
  'POST /api/billing/confirm': 'billing.confirmed',
  'POST /api/billing/portal': 'billing.managed',
};

const PATTERNS = Object.entries(ACTIONS).map(([spec, action]) => {
  const [method, path] = spec.split(' ');
  const keys = [...path.matchAll(/:(\w+)/g)].map((m) => m[1]);
  return { method, action, keys, at: new RegExp(`^${path.replace(/:\w+/g, '([^/?]+)')}$`) };
});

/** The action a request to `path`, such as `/api/tables/t1/join`, stands for, or null. */
export function actionOf(
  method: string,
  path: string,
): { action: string; params: Record<string, string> } | null {
  const bare = path.split('?')[0];
  for (const p of PATTERNS) {
    const m = p.method === method ? p.at.exec(bare) : null;
    if (m)
      return { action: p.action, params: Object.fromEntries(p.keys.map((k, i) => [k, m[i + 1]])) };
  }
  return null;
}

/**
 * The plan analytics files a player under. This is the one place analytics reads plans,
 * so a change to the tiers is followed here. `none` means paid plans aren't in force.
 */
export function planOf(a: Actor): { plan: string; paid: boolean } {
  if (a.plan !== undefined) return { plan: String(a.plan), paid: isPaidPlan(a.plan) };
  return a.subscribed ? { plan: 'subscribed', paid: true } : { plan: 'none', paid: false };
}

export const ACCOUNTS = ['anonymous', 'guest', 'account'] as const;

/** The groups analytics compares players in. Nothing here names one. */
export const segmentOf = (a: Actor): Traits => ({
  account: hasAccount(a) ? 'account' : a.guest ? 'guest' : 'anonymous',
  ...planOf(a),
});

/** How long someone has been around. */
export const tenureOf = (days: number) =>
  days < 1 ? 'new' : days < 7 ? 'week' : days < 30 ? 'month' : 'longer';

/** Ways a match is played, as the game page names them. */
export const PLAY_MODES = ['local', 'daily', 'ranked', 'archive', 'challenge', 'online'] as const;
export const playMode = (m: string) =>
  (PLAY_MODES as readonly string[]).includes(m) ? m : 'other';

export const OPPONENTS = ['solo', 'bots', 'people', 'mixed', 'shared', 'group'] as const;
export type Opponents = (typeof OPPONENTS)[number];

/** Who a player meets in a match. `shared` is several people on one device. */
export function opponentsOf(m: {
  seats: number;
  bots: number;
  shared?: boolean;
  group?: boolean;
}): Opponents {
  if (m.group) return 'group';
  if (m.seats <= 1) return 'solo';
  if (m.shared) return 'shared';
  if (!m.bots) return 'people';
  return m.seats - m.bots <= 1 ? 'bots' : 'mixed';
}

/** How many play and who the others are. */
export function lineupOf(m: {
  seats: number;
  bots: number;
  strength?: Strength | null;
  shared?: boolean;
  group?: boolean;
}): Traits {
  return {
    opponents: opponentsOf(m),
    seats: m.seats,
    bots: m.bots,
    ...(m.bots && m.strength && BOT_STRENGTHS.includes(m.strength)
      ? { bot_strength: m.strength }
      : {}),
  };
}

/** A table's pace in the words players see. */
export const paceOf = (p: TablePace | undefined) => (p === 'unhurried' ? 'turn_based' : 'live');

export const ENDINGS = ['won', 'lost', 'draw', 'forfeited', 'done'] as const;
export type Ending = (typeof ENDINGS)[number];

/** How a match ended for `seat`. `done` when it has no winner or `seat` is nobody's alone. */
export function endingOf(r: Result, seat: Seat | null, seats: number, teams?: number): Ending {
  if (seat !== null && r.forfeit === seat) return 'forfeited';
  if (r.coop) return r.coop;
  if (seat === null) return 'done';
  const won = r.winners.includes(seat);
  if (seats === 1) return won ? 'won' : 'lost';
  if (teams && seats > teams) {
    const team = winningTeam(r.winners, seats, teams);
    if (team >= 0) return teamOf(seat, teams) === team ? 'won' : 'lost';
  }
  if (!r.winners.length || r.winners.length === seats) return 'draw';
  if (!won) return 'lost';
  return r.winners.length > 1 ? 'draw' : 'won';
}

/** Whole seconds in `ms`, at most a day. */
export const secondsOf = (ms: number) => Math.round(Math.min(Math.max(ms, 0), 86_400_000) / 1000);
