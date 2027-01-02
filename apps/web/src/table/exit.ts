// How a player walks away from a table, on its page and wherever it is listed.
import type { Table } from 'zolvery/platform';
import type { Manifest } from 'zolvery/runtime';
import { names } from '../app/format';
import type { IconName } from '../app/icons';
import type { Question } from '../app/ui';
import { heir } from './seating';

export interface Exit {
  label: string;
  icon: IconName;
  action: 'leave' | 'forfeit';
  body?: { match: string };
  /** Asked first when walking away concerns others or can't be taken back. */
  ask?: Question;
}

/**
 * Gives up a seat. A host leaving others behind hears what becomes of the
 * table first. `stays` says how to step away from the table's page instead.
 */
export function leaving(table: Table, me: string | null, stays?: string): Exit {
  const others = table.players.filter((p) => p.id !== me).map((p) => p.name);
  const next = heir(table, me);
  const label = others.length ? 'Leave table' : table.invitation ? 'Cancel invite' : 'Close table';
  const exit: Exit = { label, icon: others.length ? 'leave' : 'close', action: 'leave' };
  if (table.host !== me || table.matched || !others.length) return exit;
  const says = next
    ? `${next.name} becomes the host.`
    : `The table closes for ${names(others)}, since guests can't host this game.`;
  return {
    ...exit,
    ask: {
      title: 'Leave this table?',
      says: stays ? `${says} To keep your seat, ${stays}` : says,
      keep: 'Stay',
      go: 'Leave table',
    },
  };
}

/** Ends the match under way, or cancels the invite it began ahead of. */
export function quitting(
  table: Table,
  m: Pick<Manifest, 'coop' | 'teams'>,
  me: string | null,
  how: 'cancel' | 'forfeit',
): Exit {
  if (how === 'cancel')
    return {
      label: 'Cancel invite',
      icon: 'close',
      action: 'leave',
      ask: {
        title: 'Cancel this invite?',
        says: 'The link stops working and this game is discarded.',
        keep: 'Keep it',
        go: 'Cancel invite',
      },
    };
  const { id, observation } = table.match!;
  const { seats } = observation;
  // Whether forfeiting hands the other player a win. Real-time matches that
  // matchmaking found are between two people, whatever bots fill other seats.
  const relayed = !!table.matched && !!table.device;
  const two = !m.coop && (relayed ? !m.teams : seats.length === 2);
  const rival = relayed ? table.players.find((p) => p.id !== me) : seats.find((s) => !s.local);
  return {
    label: 'Forfeit',
    icon: 'flag',
    action: 'forfeit',
    body: { match: id },
    ask: {
      title: 'Forfeit this game?',
      says: two
        ? `${rival?.name} wins and the game ends now.`
        : m.teams?.length === 2
          ? 'The other team wins and the game ends now for everyone.'
          : 'The game ends now for everyone at the table.',
      keep: 'Keep playing',
      go: 'Forfeit',
    },
  };
}

/** The way out the table's page offers now. Null once there is nothing to end. */
export function exitOf(
  table: Table,
  m: Pick<Manifest, 'coop' | 'teams'>,
  me: string | null,
): Exit | null {
  if (!table.players.some((p) => p.id === me)) return null;
  if (table.status === 'waiting') return leaving(table, me);
  if (table.status !== 'playing' || !table.match || table.match.observation.me === null)
    return null;
  return quitting(table, m, me, table.invitation?.open ? 'cancel' : 'forfeit');
}
