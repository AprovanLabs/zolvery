// Who hears about what happens at a table, and in which words.
import type { TableAlertKind, TableBrief } from 'zolvery/platform';
import type { TableEvent } from '../tables/events';
import { clip, lineup, names, outcome, seated } from '../tables/words';

/** Something one player may be told. */
export interface News {
  kind: TableAlertKind;
  table: string;
  to: string;
  /** Who caused it, when known. */
  by: string | null;
  match: string | null;
}

type Played = NonNullable<TableBrief['match']>;
const up = (m: Played) => m.turn.flatMap((s) => m.seats[s]?.player ?? []);
const moverOf = (m: Played | null) =>
  m && m.mover !== null ? (m.seats[m.mover]?.player ?? null) : null;
const nameOf = (t: TableBrief, id: string | null) =>
  t.players.find((p) => p.id === id)?.name ??
  t.match?.seats.find((s) => id && s.player === id)?.name ??
  null;

/** Live tables are played together, so only invitations reach players away from them. */
export function newsOf(e: TableEvent): News[] {
  if (e.kind === 'missed') return [];
  const t = e.table;
  const m = t.match;
  const tell = (to: string[], by: string | null): News[] =>
    to
      .filter((p) => p !== by)
      .map((p) => ({ kind: e.kind, table: t.id, to: p, by, match: m?.id ?? null }));
  const others = t.players.map((p) => p.id);
  if (e.kind === 'invited') return tell([e.player], e.from);
  if (t.pace !== 'unhurried') return [];
  switch (e.kind) {
    case 'joined':
      return tell(others, e.player);
    case 'started':
      return tell(others, e.by);
    case 'turn':
      return tell(e.players, moverOf(m));
    case 'over':
      return tell(others, e.by);
    case 'rematch':
      return tell(
        t.players.filter((p) => !p.ready).map((p) => p.id),
        e.player,
      );
  }
}

/** Words cut to what a notification holds. */
export const said = (title: string, body: string) => ({
  title: clip(title, 80),
  body: clip(body, 160),
});

/** The words for news that still holds at `t`, or null. */
export function wordsFor(n: News, t: TableBrief): { title: string; body: string } | null {
  const me = t.players.find((p) => p.id === n.to);
  const who = nameOf(t, n.by);
  if (n.kind === 'invited') {
    if (me || !who || t.free <= 0) return null;
    return said(
      `${who} invited you to play ${t.title}`,
      t.pace === 'unhurried' ? 'Join whenever it suits you.' : 'Join now to play together.',
    );
  }
  if (!me) return null;
  if (n.kind === 'joined') {
    if (!who || t.status === 'playing') return null;
    return said(
      `${who} joined your ${t.title} table`,
      `${t.players.length} players are at the table.`,
    );
  }
  const m = t.match;
  if (!m || m.id !== n.match) return null;
  const mine = up(m).includes(n.to);
  switch (n.kind) {
    case 'started': {
      if (t.status !== 'playing') return null;
      const next = seated(m, m.turn);
      if (who && m.mover !== null && m.seats[m.mover]?.player !== n.by) {
        const now = mine ? "It's your turn" : next.length ? `It's ${names(next)}'s turn` : '';
        return said(
          `${who} joined your ${t.title} game`,
          [now, lineup(m)].filter(Boolean).join(' · '),
        );
      }
      const turn = mine
        ? "It's your turn"
        : next.length === 1
          ? `${next[0]} goes first`
          : next.length
            ? `Waiting on ${names(next)}`
            : '';
      return said(`${t.title} has started`, [turn, lineup(m)].filter(Boolean).join(' · '));
    }
    case 'turn': {
      if (t.status !== 'playing' || !mine) return null;
      const last = m.mover === null ? null : m.seats[m.mover];
      const moved =
        last && last.player !== n.to ? `${last.name} moved` : 'The game is waiting for you';
      return said(
        `Your turn in ${t.title}`,
        m.seats.length > 2 ? `${moved} · ${lineup(m)}` : moved,
      );
    }
    case 'over': {
      if (!m.winners) return null;
      const seat = m.seats.findIndex((s) => s.player === n.to);
      const won = m.winners;
      const draw = !won.length || won.length === m.seats.length;
      const title = m.outcome
        ? m.forfeit !== undefined
          ? `${t.title} ended early`
          : m.outcome === 'done'
            ? `${t.title} is over`
            : `You ${m.outcome} ${t.title} together`
        : draw
          ? `${t.title} ended in a draw`
          : won.includes(seat)
            ? `You won at ${t.title}`
            : `${outcome(m)} at ${t.title}`;
      const quit = m.forfeit === undefined ? null : m.seats[m.forfeit].name;
      return said(title, `${lineup(m)} · ${quit ? `${quit} forfeited` : 'Game over'}`);
    }
    case 'rematch':
      if (!who || me.ready || t.status !== 'over') return null;
      if (!t.players.find((p) => p.id === n.by)?.ready) return null;
      return said(
        `${who} wants ${m.coop ? 'to play again' : 'a rematch'}`,
        `${t.title} · ${lineup(m)}`,
      );
  }
}
