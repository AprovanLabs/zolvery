// What a chat app hears about a table, and when.
import {
  CAPTIONS,
  type ChatTable,
  type GameDetail,
  type LiveMatch,
  type Table,
  type TableAction,
  type TurnReason,
  tablePath,
  turnKey,
  turnPath,
} from 'zolvery/platform';
import type { Observation } from 'zolvery/runtime';
import { names } from '../app/format';
import { verdict } from '../play/model';

type Game = Pick<GameDetail, 'manifest'>;

const clip = (s: string, most: number) => {
  const all = [...s];
  return all.length > most
    ? `${all
        .slice(0, most - 1)
        .join('')
        .trimEnd()}…`
    : s;
};

const isAhead = (t: Table) => !!t.invitation?.open && !!t.match;
const myTurn = (o: Observation) => !o.result && o.me !== null && o.turn.includes(o.me);
const hasOthers = (o: Observation) => o.seats.some((s) => s.seat !== o.me && !s.bot);
const askedAgain = (t: Table, me: string | null) =>
  t.status === 'over' && t.players.some((p) => p.id === me && p.ready);

/** How a match ended, in words for everyone. */
export const outcome = (o: Observation, teams?: readonly string[]) =>
  o.result
    ? verdict(
        {
          ...o,
          result: { ...o.result, label: undefined },
          seats: o.seats.map((s) => ({ ...s, local: false })),
        },
        teams,
      )
    : '';

/** A table as a chat app needs it. */
export function chatTable(t: Table, { manifest }: Game, me: string | null): ChatTable {
  const title = manifest.name;
  const m = t.status === 'waiting' ? null : t.match;
  const o = m?.observation;
  const ahead = isAhead(t);
  const mine = t.players.find((p) => p.id === me);
  const name = (s: number) => o?.seats[s]?.name ?? 'Someone';
  const who = mine?.name ?? t.players.find((p) => p.id === t.host)?.name ?? 'Someone';
  const host = t.players.find((p) => p.id === t.host)?.name ?? who;
  const room = t.invitation?.players ?? manifest.seats.max;

  let sub = `${host} invited you`;
  let summary = `${host} invited you to play ${title}`;
  let moment = m && o ? { id: m.id, seq: o.seq } : null;
  if (ahead && o) {
    // Nobody has taken the other seat yet, so there is no one to name.
    if (o.seq === 0) moment = null;
    else summary = `${host} invited you to play ${title} and made the first move`;
  } else if (t.status === 'over' && askedAgain(t, me)) {
    sub = manifest.coop ? `${who} wants to play again` : `${who} wants a rematch`;
    summary = `${sub} in ${title}`;
  } else if (o?.result) {
    sub = outcome(o, manifest.teams);
    summary = `${title}: ${sub}`;
  } else if (t.status === 'over') {
    sub = 'Game over';
    summary = `${title} is over`;
  } else if (o) {
    const up = o.turn.filter((s) => !o.seats[s]?.bot).map(name);
    sub =
      up.length === 1
        ? `${up[0]}'s move`
        : up.length > 1 && up.length <= 2
          ? `${names(up)} to move`
          : up.length > 2
            ? 'Everyone moves'
            : 'Game in progress';
    summary =
      t.mover !== undefined && !o.seats[t.mover]?.bot
        ? `${name(t.mover)} played ${title}`
        : o.seq > 0 && mine
          ? `${who} played ${title}`
          : `${title} started`;
  }

  return {
    id: t.id,
    game: t.game,
    title,
    rev: t.rev,
    status: t.status,
    seated: !!mine,
    myTurn: t.status === 'playing' && !!o && myTurn(o),
    invite: ahead || (t.status === 'waiting' && t.players.length < room),
    players: t.players.map(({ id, name }) => ({ id, name })),
    match: moment,
    caption: clip(title, CAPTIONS.caption),
    subcaption: clip(sub, CAPTIONS.subcaption),
    summary: clip(summary, CAPTIONS.summary),
  };
}

/** The address a bubble for this table opens. */
export const bubblePath = (c: ChatTable) =>
  c.match ? turnPath(c.id, c.match.id, c.match.seq) : tablePath(c.id);

/** Names one thing a chat may be told, so sending it once is enough. */
export const momentOf = (c: ChatTable) =>
  [c.id, c.status, c.match ? turnKey(c.match.id, c.match.seq) : '', c.subcaption].join('|');

/** The label of the button that sends this to the chat, or null when there is nobody to tell. */
export function sendLabel(t: Table, { manifest }: Game, me: string | null): string | null {
  if (!t.players.some((p) => p.id === me)) return null;
  if (t.status === 'waiting')
    return t.players.length < (t.invitation?.players ?? manifest.seats.max) ? 'Send invite' : null;
  if (isAhead(t)) return 'Send invite';
  const o = t.match?.observation;
  if (!o || o.me === null || !hasOthers(o) || t.players.length < 2) return null;
  if (askedAgain(t, me)) return manifest.coop ? 'Send invite' : 'Send rematch';
  if (t.status === 'over') return 'Send result';
  if (myTurn(o) || t.match?.botting) return null;
  return t.mover === undefined || t.mover === o.me ? 'Send move' : 'Send reminder';
}

/** Whose turn it is, for the player looking. */
export function turnLine(t: Table): string {
  const o = t.match?.observation;
  if (!o || o.me === null || o.result) return '';
  const ahead = isAhead(t);
  if (myTurn(o)) {
    if (ahead && t.mover === undefined) return 'Make the first move';
    return 'Your turn';
  }
  if (ahead) return 'Waiting for them to join';
  const up = o.turn.map((s) => o.seats[s]).filter((s) => s && !s.bot);
  if (up.length === 1) return `${up[0].name}'s turn`;
  return up.length ? `Waiting for ${up.length} players` : 'One moment';
}

/** Follows one table and decides when the chat should hear about it. */
export function chatTurns(me: string | null) {
  let table: Table | null = null;
  /** The match this player moved in, until the turn has passed. */
  let owed: string | null = null;

  const merge = (t: Table, m: LiveMatch): Table => ({
    ...t,
    match: m,
    status: m.observation.result ? 'over' : t.status,
  });

  const settle = (): TurnReason | null => {
    const m = table?.match;
    if (!owed || !table || !m) return null;
    if (m.id !== owed) {
      owed = null;
      return null;
    }
    const o = m.observation;
    if (!o.result && (m.botting || myTurn(o))) return null;
    owed = null;
    if (!hasOthers(o)) return null;
    return o.result ? 'over' : isAhead(table) ? 'invite' : 'move';
  };

  const take = (next: Table) => {
    const old = table?.match;
    // A move's answer can arrive before the table catches up.
    table =
      old &&
      next.match &&
      old.id === next.match.id &&
      !next.match.observation.result &&
      (old.observation.seq > next.match.observation.seq || !!old.observation.result)
        ? merge(next, old)
        : next;
    return table;
  };

  return {
    get: () => table,
    take(next: Table): TurnReason | null {
      take(next);
      return settle();
    },
    moved(m: LiveMatch): TurnReason | null {
      const old = table?.match;
      if (!table || !old || old.id !== m.id) return null;
      if (m.observation.seq >= old.observation.seq && !old.observation.result)
        table = { ...merge(table, m), mover: m.observation.me ?? undefined };
      owed = m.id;
      return settle();
    },
    acted(action: TableAction, next: Table): TurnReason | null {
      const t = take(next);
      const o = t.match?.observation;
      switch (action) {
        case 'forfeit':
        case 'claim':
          owed = null;
          if (!o || !hasOthers(o)) return null;
          return o.result ? 'over' : myTurn(o) ? null : 'move';
        case 'rematch':
          owed = null;
          if (t.players.length < 2) return null;
          return t.status === 'playing' || askedAgain(t, me) ? 'rematch' : null;
        case 'start':
          return o && hasOthers(o) ? 'start' : null;
        default:
          return settle();
      }
    },
  };
}
