// Groups of people playing in person around one device. The engine gives such
// a game one seat; the group says who really plays. No Date, no DOM.
import type {
  Group,
  GroupChoice,
  GroupDef,
  GroupPlayer,
  Move,
  Scoring,
  Setting,
  Settings,
} from '../api';
import { check, fits, isInt, isObject, isText, own } from './check';
import { LIMITS } from './protocol';
import {
  areTeams,
  dealTeams,
  smallestTeam,
  TEAM_LEAST,
  TEAM_NAMES,
  TEAMS_RULE,
  teamNames,
  teamSizes,
} from './teams';

/** Longest name a player in a group may have. */
export const GROUP_NAME = 16;
/** The move that changes a group during a match. */
export const REGROUP = 'regroup';

const SCORING: readonly Scoring[] = ['players', 'teams', 'together'];
const MOST_IDS = 10_000;

/** What a game allows of its group. */
export interface GroupLimits {
  min: number;
  max: number;
  /** How many are offered at first. */
  start: number;
  scoring: Scoring[];
  /** Present when teams may play. `names` has one entry per possible team. */
  teams?: { min: number; names: string[] };
  open?: true;
  /** Present when the group may change during a match. */
  changes?: true;
  anytime?: string[];
}

export type { GroupChoice };

/** The argument of the `regroup` move. */
export interface Regroup {
  group?: GroupChoice;
  settings?: Settings;
}

export const regroupMove = (change: Regroup): Move => [REGROUP, change];
export const isRegroup = (move: unknown) => Array.isArray(move) && move[0] === REGROUP;

/** The name of a player who gave none. */
export const usualName = (id: number) => `Player ${id + 1}`;

/** The manifest's form of a declared group. */
export function describeGroup(g: GroupDef): unknown {
  check(isObject(g) && Array.isArray(g.players), 'group needs players: [min, max]');
  for (const key of ['change', 'hold'] as const)
    check(g[key] === undefined || typeof g[key] === 'function', `group.${key} must be a function`);
  check(g.change || (!g.anytime && !g.hold), 'group.anytime and group.hold need group.change');
  const scoring = g.scoring ?? ['players'];
  const [min, max] = g.players;
  let teams: GroupLimits['teams'];
  if (Array.isArray(scoring) && scoring.includes('teams')) {
    const t = g.teams ?? [2, 4];
    if (typeof t === 'number' || (Array.isArray(t) && typeof t[0] === 'string')) {
      const names = teamNames(t as number | readonly string[]);
      check(areTeams(names), TEAMS_RULE);
      teams = { min: names.length, names: names.slice() };
    } else {
      const most = TEAM_NAMES.length;
      check(Array.isArray(t) && isInt(t[0], 2, most) && isInt(t[1], t[0], most), TEAMS_RULE);
      const high = g.teams ? t[1] : Math.max(2, Math.min(t[1], Math.floor(max / TEAM_LEAST)));
      teams = { min: t[0], names: TEAM_NAMES.slice(0, high) };
    }
  } else check(g.teams === undefined, "group.teams needs 'teams' in group.scoring");
  return {
    min,
    max,
    start: g.start,
    scoring,
    teams,
    open: g.open,
    changes: !!g.change,
    anytime: g.anytime,
  };
}

/** Validates what a game allows of its group. */
export function checkLimits(v: any, settings: Record<string, Setting>): GroupLimits {
  check(isObject(v), 'Invalid group');
  const { min, max } = v;
  check(
    isInt(min, 2, LIMITS.group) && isInt(max, min, LIMITS.group),
    `A group has 2 to ${LIMITS.group} players`,
  );
  check(
    Array.isArray(v.scoring) &&
      v.scoring.length > 0 &&
      v.scoring.every((s: Scoring) => SCORING.includes(s)) &&
      new Set(v.scoring).size === v.scoring.length,
    `group.scoring lists ${SCORING.join(', ')}`,
  );
  const scoring: Scoring[] = v.scoring.slice();
  const out: GroupLimits = { min, max, start: 0, scoring };
  if (scoring.includes('teams')) {
    const t = v.teams;
    check(isObject(t) && areTeams(t.names) && isInt(t.min, 2, t.names.length), TEAMS_RULE);
    check(max >= t.names.length * TEAM_LEAST, `Each team needs ${TEAM_LEAST} players`);
    check(
      scoring.length > 1 || min >= t.min * TEAM_LEAST,
      `A game only for teams needs at least ${t.min * TEAM_LEAST} players`,
    );
    out.teams = { min: t.min, names: t.names.slice() };
  }
  const low = fewestIn(out, scoring[0]);
  check(v.start === undefined || isInt(v.start, min, max), 'group.start is outside the players');
  out.start = Math.max(low, v.start ?? Math.min(max, Math.max(min, 4)));
  if (v.open === true) {
    check(scoring.includes('together'), "group.open needs 'together' in group.scoring");
    out.open = true;
  }
  if (v.changes === true) out.changes = true;
  if (v.anytime !== undefined) {
    check(
      out.changes && Array.isArray(v.anytime) && v.anytime.every((id: string) => own(settings, id)),
      'group.anytime lists ids of settings',
    );
    if (v.anytime.length) out.anytime = [...new Set<string>(v.anytime)];
  }
  return out;
}

/** Whether this way of scoring keeps no list of players. */
export const isOpen = (l: GroupLimits, scoring: Scoring) => !!l.open && scoring === 'together';

/** Fewest players with this scoring and number of teams. */
export const fewestIn = (l: GroupLimits, scoring: Scoring, teams = l.teams?.min ?? 2) =>
  scoring === 'teams' ? Math.max(l.min, teams * TEAM_LEAST) : l.min;

const clean = (v: unknown) => {
  if (v === undefined) return '';
  check(typeof v === 'string', 'Each player needs a name');
  const name = v.replace(/\s+/g, ' ').trim();
  check(name.length <= GROUP_NAME, `Keep names to ${GROUP_NAME} letters`);
  return name;
};

/** Fills in blank names and tells equal ones apart. */
function named(list: GroupPlayer[]): GroupPlayer[] {
  const used = new Set<string>();
  return list.map(({ id, name }) => {
    const base = name || usualName(id);
    let out = base;
    for (let k = 2; used.has(out.toLowerCase()); k++) {
      const tail = ` ${k}`;
      out = base.slice(0, GROUP_NAME - tail.length).trimEnd() + tail;
    }
    used.add(out.toLowerCase());
    return { id, name: out };
  });
}

/**
 * The group a choice makes. With `before`, changes that group during a match:
 * players keep their ids and newcomers get ids from `next` on.
 */
export function resolveGroup(
  l: GroupLimits,
  choice: unknown = {},
  before?: Group,
  next = 0,
): Group {
  check(isObject(choice), 'Choose who is playing');
  const c = choice as GroupChoice;
  const scoring = c.scoring ?? before?.scoring ?? l.scoring[0];
  check(l.scoring.includes(scoring), 'Choose how to keep score');
  check(!before || scoring === before.scoring, 'Scoring stays the same during a game');

  let count = 0;
  if (scoring === 'teams') {
    const t = l.teams!;
    const given = Array.isArray(c.teams) ? c.teams.length : c.teams;
    count = (given ?? before?.teams.length ?? t.min) as number;
    check(isInt(count, t.min, t.names.length), `Choose ${t.min} to ${t.names.length} teams`);
    check(!before || count === before.teams.length, 'The teams stay the same during a game');
  }
  if (isOpen(l, scoring)) return { scoring, players: [], teams: [], split: [] };

  const low = fewestIn(l, scoring, count);
  const was = before?.players ?? [];
  let fresh = before ? Math.max(next, ...was.map((p) => p.id + 1)) : 0;
  const teams = count ? l.teams!.names.slice(0, count) : [];
  // Teams keep track of their own order unless they list their players.
  const asked = c.players ?? (before ? was : count ? [] : Math.max(low, l.start));
  const n = Array.isArray(asked) ? asked.length : asked;
  if (count && n === 0) return { scoring, players: [], teams, split: [] };
  check(isInt(n, low, l.max), `Choose ${low} to ${l.max} players`);

  const list: GroupPlayer[] = [];
  if (Array.isArray(asked)) {
    for (const p of asked as readonly any[]) {
      check(typeof p === 'string' || isObject(p), 'Each player needs a name');
      const name = clean(typeof p === 'string' ? p : p.name);
      let id: number;
      if (!before) id = list.length;
      else if (typeof p !== 'string' && p.id !== undefined) {
        check(
          was.some((w) => w.id === p.id) && !list.some((w) => w.id === p.id),
          'That player has left',
        );
        id = p.id;
      } else if (typeof p === 'string' && was[list.length]) id = was[list.length].id;
      else id = fresh++;
      list.push({ id, name });
    }
    check(new Set(list.map((p) => p.id)).size === n, 'Each player plays once');
  } else {
    for (let i = 0; i < n; i++) list.push(was[i] ? { ...was[i] } : { id: fresh++, name: '' });
  }
  const players = named(list);
  if (!count) return { scoring, players, teams: [], split: [] };

  let split: number[];
  if (c.split !== undefined) {
    check(
      Array.isArray(c.split) &&
        c.split.length === n &&
        c.split.every((t) => isInt(t, 0, count - 1)),
      'Give each player a team',
    );
    split = c.split.slice();
  } else if (before) {
    split = [];
    for (const p of players) {
      const i = was.findIndex((w) => w.id === p.id);
      split.push(i >= 0 ? before.split[i] : -1);
    }
    for (let i = 0; i < n; i++) if (split[i] < 0) split[i] = smallestTeam(teamSizes(split, count));
  } else split = dealTeams(n, count);
  const sizes = teamSizes(split, count);
  teams.forEach((name, t) => {
    check(sizes[t] >= TEAM_LEAST, `${name} needs at least ${TEAM_LEAST} players`);
  });
  return { scoring, players, teams, split };
}

/** The id after every id given so far. */
export const joinedAfter = (g: Group, before = 0) =>
  Math.max(before, ...g.players.map((p) => p.id + 1));

/** Applies a change made during a match. */
export function applyRegroup(
  l: GroupLimits,
  defs: Record<string, Setting>,
  now: { group: Group; settings: Settings; joined?: number },
  change: unknown,
): { group: Group; settings: Settings } {
  check(l.changes, 'Players stay the same during this game');
  check(isObject(change), 'Choose who is playing');
  const group = resolveGroup(l, change.group ?? {}, now.group, now.joined);
  const settings = { ...now.settings };
  const given = change.settings ?? {};
  check(isObject(given), 'Settings must be an object');
  for (const id of Object.keys(given)) {
    check(own(defs, id) && fits(defs[id], given[id]), `Invalid value for ${id}`);
    check(
      given[id] === settings[id] || l.anytime?.includes(id),
      `${defs[id].label} stays the same during a game`,
    );
    settings[id] = given[id];
  }
  return { group, settings };
}

/** Checks the shape of a group the rules returned. */
export function checkGroup(v: any): Group {
  check(isObject(v) && SCORING.includes(v.scoring), 'Invalid group');
  check(Array.isArray(v.players) && v.players.length <= LIMITS.group, 'Invalid group');
  const players = v.players.map((p: any): GroupPlayer => {
    check(isObject(p) && isInt(p.id, 0, MOST_IDS) && isText(p.name, GROUP_NAME), 'Invalid player');
    return { id: p.id, name: p.name };
  });
  check(new Set(players.map((p: GroupPlayer) => p.id)).size === players.length, 'Invalid group');
  check(Array.isArray(v.teams) && Array.isArray(v.split), 'Invalid group');
  const t = v.teams.length;
  check(
    v.scoring === 'teams'
      ? areTeams(v.teams) &&
          v.split.length === players.length &&
          v.split.every((x: unknown) => isInt(x, 0, t - 1))
      : t === 0 && v.split.length === 0,
    'Invalid teams',
  );
  return { scoring: v.scoring, players, teams: v.teams.slice(), split: v.split.slice() };
}

/** Groups worth trying a game with: the fewest and the most of each way to score, and teams alone. */
export function sampleGroups(l: GroupLimits): GroupChoice[] {
  const out: GroupChoice[] = [];
  for (const scoring of l.scoring) {
    if (isOpen(l, scoring)) {
      out.push({ scoring });
      continue;
    }
    out.push({ scoring, players: fewestIn(l, scoring) });
    out.push({
      scoring,
      players: l.max,
      ...(scoring === 'teams' ? { teams: l.teams!.names.length } : {}),
    });
    if (scoring === 'teams') out.push({ scoring, players: [] });
  }
  return out;
}
