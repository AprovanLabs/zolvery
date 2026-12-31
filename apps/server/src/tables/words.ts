// Plain words about a table, for previews and alerts.
import type { TableBrief } from 'zolvery/platform';

const list = new Intl.ListFormat('en', { type: 'conjunction' });
export const names = (all: readonly string[]) =>
  list.format(all.length > 3 ? [...all.slice(0, 2), `${all.length - 2} others`] : all);

/** One line of at most `max` characters. */
export const clip = (s: string, max: number) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
};

type Played = NonNullable<TableBrief['match']>;
export const seated = (m: Played, seats: readonly number[]) => seats.map((s) => m.seats[s].name);

/** "Ada vs Bo" or "Ada, Bo, and Cy". */
export const lineup = (m: Played) =>
  m.seats.length === 2
    ? `${m.seats[0].name} vs ${m.seats[1].name}`
    : names(m.seats.map((s) => s.name));

/** "Ada won" or "It's a draw". */
export function outcome(m: Played): string {
  const won = m.winners ?? [];
  if (!won.length || won.length === m.seats.length) return "It's a draw";
  return `${names(seated(m, won))} won`;
}

/** One line that says where a table stands. */
export function headline(t: TableBrief): string {
  const m = t.match;
  if (t.status === 'waiting')
    return t.free > 0
      ? `${t.host.name} invited you to play ${t.title}`
      : `${t.title} is about to start`;
  if (!m) return `${t.title} on Zolvery`;
  if (t.free > 0 && t.status === 'playing') return `${t.host.name} invited you to play ${t.title}`;
  if (m.winners) {
    const said = outcome(m);
    return said.endsWith(' won') ? `${said} at ${t.title}` : `${t.title} ended in a draw`;
  }
  const up = seated(m, m.turn);
  if (up.length === 1) return `${up[0]}'s turn in ${t.title}`;
  return up.length ? `Waiting on ${names(up)} in ${t.title}` : `${t.title} in progress`;
}

/** A second line with more about the table. */
export function details(t: TableBrief): string {
  const m = t.match;
  const pace = t.pace === 'unhurried' ? 'Play whenever it suits you.' : '';
  if (t.status === 'waiting') {
    const others = t.players.filter((p) => p.id !== t.host.id).map((p) => p.name);
    const who = others.length ? `${names(others)} ${others.length === 1 ? 'is' : 'are'} in.` : '';
    return [who, pace || 'Join the table on Zolvery.'].filter(Boolean).join(' ');
  }
  if (!m) return 'This game has ended.';
  if (t.free > 0 && t.status === 'playing')
    return m.mover === null
      ? `Accept to start playing. ${pace}`.trim()
      : `${m.seats[m.mover].name} made the first move. Accept to play yours.`;
  if (m.winners)
    return m.forfeit !== undefined
      ? `${lineup(m)} · ${m.seats[m.forfeit].name} forfeited`
      : `${lineup(m)} · Game over`;
  const last = m.mover === null ? 'The game has started' : `${m.seats[m.mover].name} just moved`;
  return `${lineup(m)} · ${last}`;
}
