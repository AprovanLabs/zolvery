// Passing a turn along in a chat.
import { type GameDetail, sharePath, type Table } from 'zolvery/platform';
import { victors } from 'zolvery/runtime';
import { names } from '../app/format';
import type { Shared } from '../app/host';

export interface Handoff {
  /** True once the match is over. */
  over: boolean;
  label: string;
  /** True when this is the thing to do next. */
  urgent: boolean;
  shared: Shared;
}

/** Private games have no preview of their own, so their links keep words beside them. */
const previewed = (game: Pick<GameDetail, 'private'>) => !game.private;

/** Whether the viewer will have turns to pass along in this match. */
export function passesTurns(t: Table, me: string | null) {
  return (
    !!t.pace &&
    t.status === 'playing' &&
    t.players.some((p) => p.id === me) &&
    t.players.some((p) => p.id !== me)
  );
}

/**
 * What the viewer may pass along from this table. Unhurried tables always
 * offer it while others hold the turn, and live ones only when those are away.
 */
export function handoff(
  t: Table,
  game: Pick<GameDetail, 'manifest' | 'private'>,
  me: string | null,
  origin: string,
): Handoff | null {
  const m = t.match;
  if (!m || m.observation.me === null || !t.players.some((p) => p.id === me)) return null;
  const o = m.observation;
  const title = game.manifest.name;
  const others = t.players.filter((p) => p.id !== me);
  if (!others.length) return null;
  const shared = (text: string): Shared => ({
    url: origin + sharePath(t.id, m.id, o.seq),
    title,
    text,
    bare: previewed(game),
    table: { id: t.id, match: m.id, seq: o.seq },
  });

  if (o.result) {
    if (t.status !== 'over' || (!t.pace && others.some((p) => p.here))) return null;
    const { winners, coop, forfeit } = o.result;
    const text = coop
      ? forfeit !== undefined
        ? `${title} ended early`
        : coop === 'done'
          ? `We finished ${title}`
          : `We ${coop} ${title} together`
      : !winners.length || winners.length === o.seats.length
        ? `Draw in ${title}`
        : o.me !== null && victors(o.result, o.seats.length, game.manifest.teams).includes(o.me)
          ? `${winners.length > 1 ? 'We' : 'I'} won at ${title}`
          : `${names(winners.map((s) => o.seats[s].name))} won at ${title}`;
    return { over: true, label: 'Share result', urgent: false, shared: shared(text) };
  }

  if (t.status !== 'playing' || m.botting || o.turn.includes(o.me!)) return null;
  const up = o.turn.map((s) => o.seats[s]).filter((s) => !s.bot);
  if (!up.length) return null;
  const slow = t.players.find((p) => p.id === t.claim?.player);
  const away = slow ? !slow.here : others.some((p) => !p.here);
  if (!t.pace && !away) return null;
  const mine = t.mover === o.me;
  const waiting = up.map((s) => (up.length === 1 && slow ? slow.name : s.name));
  return {
    over: false,
    label: mine ? 'Send your move' : 'Send a reminder',
    urgent: mine && away,
    shared: shared(
      up.length === 1 && o.seats.length === 2
        ? `Your turn in ${title}`
        : `${names(waiting)}: your turn in ${title}`,
    ),
  };
}

/** The invitation to a table. Once the host has moved, it shows that moment. */
export function invitation(
  t: Table,
  game: Pick<GameDetail, 'manifest' | 'private'>,
  origin: string,
): Shared {
  const title = game.manifest.name;
  const m = t.invitation?.open ? t.match : null;
  const seq = m?.observation.seq ?? 0;
  const group = (t.invitation?.players ?? 2) > 2;
  return {
    url: origin + (m && seq ? sharePath(t.id, m.id, seq) : sharePath(t.id)),
    title,
    text: m && seq ? `${title}? Your move!` : group ? `Join us for ${title}?` : `Play ${title}?`,
    bare: previewed(game),
    table: m && seq ? { id: t.id, match: m.id, seq } : { id: t.id },
  };
}

/**
 * Whether the viewer is at the table before play begins for them, with time to
 * read the rules: seated and waiting, invited to a free seat, or hosting an
 * invitation before the first move. `mayJoin` says whether a seat is open to them.
 */
export function beforePlay(t: Table, g: GameDetail, me: string | null, mayJoin: boolean) {
  const seated = t.players.some((p) => p.id === me);
  const ahead = !!t.invitation?.open;
  if (seated) return t.status === 'waiting' || (ahead && t.mover === undefined);
  if (!mayJoin || (t.status !== 'waiting' && !ahead)) return false;
  return t.players.length < (t.invitation?.players ?? g.manifest.seats.max);
}
