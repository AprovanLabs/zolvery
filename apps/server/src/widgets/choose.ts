// Which of a player's matches a widget shows, and the words about it.
import { type TableBrief, WIDGET_CONTRACT } from 'zolvery/platform';
import { coopVerdict, type Manifest, victors } from 'zolvery/runtime';
import { clip, names } from '../tables/words';

export type Played = NonNullable<TableBrief['match']>;

/** A table a widget may show. */
export interface Choice {
  brief: TableBrief;
  game: { manifest: Pick<Manifest, 'teams'> };
  ended: number | null;
}

/** What a widget showed last. */
export interface Seen {
  table: string;
  match: string;
  seq: number;
  /** When the player last tapped or moved there. */
  touched: number;
}

export const seatOf = (m: Played, player: string) => m.seats.findIndex((s) => s.player === player);
export const isOver = (c: Choice) => c.ended !== null || c.brief.match?.winners != null;
export const isMine = (c: Choice, player: string) => {
  const m = c.brief.match;
  return !!m && !isOver(c) && m.turn.includes(seatOf(m, player));
};
const at = (c: Choice) => c.ended ?? c.brief.match?.at ?? 0;

/**
 * Matches waiting on the player, then those just finished, then those waiting
 * on others, each newest first.
 */
export function ordered<C extends Choice>(all: readonly C[], player: string): C[] {
  const rank = (c: C) => (isMine(c, player) ? 0 : isOver(c) ? 1 : 2);
  return all
    .slice()
    .sort((a, b) => rank(a) - rank(b) || at(b) - at(a) || (a.brief.id < b.brief.id ? -1 : 1));
}

/**
 * The match to show after `seen`. The one shown stays while it waits on the
 * player or has just finished. Otherwise a match waiting on the player, or one
 * somebody else finished since, takes its place.
 */
export function choose<C extends Choice>(
  list: readonly C[],
  player: string,
  seen: Seen | null,
): C | null {
  const first = list[0] ?? null;
  const was = seen && list.find((c) => c.brief.id === seen.table);
  if (!seen || !was) return first;
  if (isMine(was, player) || isOver(was)) return was;
  const since = Math.max(at(was), seen.touched);
  const urgent = list.find((c) => {
    if (c === was) return false;
    if (isMine(c, player)) return true;
    const m = c.brief.match!;
    return isOver(c) && at(c) > since && m.mover !== seatOf(m, player);
  });
  return urgent ?? was;
}

/** The match after the one shown, going round. */
export function after<C extends Choice>(list: readonly C[], table: string | undefined): C | null {
  const i = list.findIndex((c) => c.brief.id === table);
  return list[(i + 1) % list.length] ?? null;
}

const nameAt = (m: Played, s: number) => (m.seats[s]?.open ? 'a friend' : (m.seats[s]?.name ?? ''));
const others = (m: Played, me: number) => m.seats.flatMap((_, s) => (s === me ? [] : [s]));
const LINE = WIDGET_CONTRACT.line;

/** `before` and `behind` around a name shortened to fit the bar. */
export const around = (before: string, name: string, behind = '') =>
  `${before}${clip(name, LINE - before.length - behind.length)}${behind}`;

const company = (m: Played, me: number) => {
  const o = others(m, me);
  return o.length === 1 ? nameAt(m, o[0]) : `${o.length} others`;
};

/** "vs Sam" or "with Sam", for the middle of the bar. */
export const titleFor = (m: Played, me: number) => around(m.coop ? 'with ' : 'vs ', company(m, me));

/** "Chess with Sam", for the list of widgets. */
export const listedAs = (b: TableBrief, me: number) =>
  clip(`${b.title} with ${company(b.match!, me)}`, 60);

const winners = (m: Played) => m.winners ?? [];

/** `c` with only the winners that truly won, so a shared place reads as a draw. */
export function settled<C extends Choice>(c: C): C {
  const m = c.brief.match;
  if (!m?.winners || m.outcome) return c;
  const n = m.seats.length;
  const won =
    m.forfeit !== undefined ? m.winners : victors({ winners: m.winners }, n, c.game.manifest.teams);
  return { ...c, brief: { ...c.brief, match: { ...m, winners: won } } };
}

/** How a match ended, from `me`'s seat. */
export function endingFor(m: Played, me: number) {
  const n = m.seats.length;
  if (m.outcome) {
    const said = coopVerdict({ coop: m.outcome, forfeit: m.forfeit }, n);
    return { said, short: clip(said, LINE), won: m.outcome === 'won', winner: undefined };
  }
  const w = winners(m);
  if (w.includes(me)) return { said: 'You won!', short: 'You won', won: true, winner: me };
  if (!w.length) return { said: "It's a draw", short: 'Draw', won: false, winner: undefined };
  const who = w.map((s) => nameAt(m, s));
  return {
    said: `${names(who)} won`,
    short: w.length === 1 ? around('', who[0], ' won') : 'You lost',
    won: false,
    winner: w[0],
  };
}

/** What the bar says while a rematch is pending, to who asked and to who may accept. */
export const REMATCH_WORDS = { waiting: 'Rematch asked', asked: 'Rematch?' };

/** Where a match stands for `me`, in a sentence and in a few words. */
export function standing(m: Played, me: number) {
  if (m.winners) {
    const e = endingFor(m, me);
    return { said: e.said, short: e.short, mine: e.won };
  }
  if (m.turn.includes(me))
    return {
      said: `Your turn ${m.coop ? 'with' : 'against'} ${names(others(m, me).map((s) => nameAt(m, s)))}`,
      short: 'Your turn',
      mine: true,
    };
  const up = m.turn.map((s) => nameAt(m, s));
  if (!up.length) return { said: `Playing with ${company(m, me)}`, short: 'In play', mine: false };
  return {
    said: `Waiting for ${names(up)}`,
    short: up.length === 1 ? `Waiting for ${up[0]}` : 'Waiting for others',
    mine: false,
  };
}

/** The same in the few characters a watch has room for. */
export function briefStanding(m: Played, me: number, most: number) {
  const { short } = standing(m, me);
  if (short.length <= most || m.winners || m.turn.length !== 1) return clip(short, most);
  const who = nameAt(m, m.turn[0]);
  return `${clip(who, most - 7)}'s turn`;
}
