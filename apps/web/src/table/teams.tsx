// Choosing teams at a table of a game with `teams`.
import type { ReactNode } from 'react';
import { botName, lineupSeats, type TablePlayer } from 'zolvery/platform';
import { type Manifest, teamSeats } from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { api, useSession } from '../app/api';
import { Button, Icon, Problem, RowButton, TextButton } from '../app/ui';
import { path } from './connection';
import { hostsTable, seatingOf, teamsAt } from './seating';
import {
  BotOptions,
  BotSeat,
  type ListProps,
  OpenSeat,
  PlayerSeat,
  SeatGroup,
  SeatSection,
} from './seats';
import './teams.css';

/** The color and shape of a team. */
export const TeamMark = ({ team }: { team: number }) => (
  <span className="teams-mark" data-team={team} aria-hidden />
);

/** One team's heading and the `Seat`s of its members. */
export const TeamGroup = ({
  team,
  name,
  action,
  framed,
  children,
}: {
  team: number;
  name: string;
  action?: ReactNode;
  framed?: boolean;
  children: ReactNode;
}) => (
  <SeatGroup mark={<TeamMark team={team} />} title={name} action={action} framed={framed}>
    {children}
  </SeatGroup>
);

/**
 * The players of a table grouped by team, with controls to change teams
 * between matches. Renders nothing for a game without `teams`.
 */
export function TeamSwitcher({ manifest, ...list }: ListProps & { manifest: Manifest }) {
  const { table, me, changed } = list;
  const { actor } = useSession();
  const { busy, error, run } = useAction();
  const names = manifest.teams;
  if (!names) return null;
  const n = names.length;
  const mine = table.players.find((p) => p.id === me);
  const hosts = hostsTable(actor, table);
  const playing = table.status === 'playing';
  const lobby = table.status === 'waiting';
  const moves = !!mine && !playing;
  const act = (action: 'team' | 'setup', body: object) =>
    void run(async () => {
      await api(`${path(table.id)}/${action}`, body);
      changed();
    });
  const move = (body: object) => act('team', body);
  const row = (p: TablePlayer, control?: ReactNode) => (
    <PlayerSeat key={p.id} {...list} player={p}>
      {control}
    </PlayerSeat>
  );
  const bot = (name: string) => <BotSeat key={name} table={table} name={name} />;
  const group = (team: number, rows: ReactNode[]) => (
    <TeamGroup
      key={team}
      team={team}
      name={names[team]}
      framed={lobby}
      action={
        moves &&
        mine!.team !== team && (
          <Button
            small
            disabled={busy}
            aria-label={`Switch to ${names[team]}`}
            onClick={() => move({ team })}
          >
            Switch
          </Button>
        )
      }
    >
      {rows}
    </TeamGroup>
  );

  const seats = table.match?.observation.seats;
  if (playing && seats)
    return (
      <div className="teams">
        {names.map((_, team) =>
          group(team, [
            ...table.players.filter((p) => p.team === team).map((p) => row(p)),
            ...teamSeats(team, seats.length, n)
              .filter((s) => seats[s].bot)
              .map((s) => bot(seats[s].name)),
          ]),
        )}
      </div>
    );

  const { people, most, free } = seatingOf(manifest, table);
  const l = teamsAt(manifest, table);
  const extra = l.seats - people;
  let made = 0;
  const filled = lineupSeats(l).map((p) => p ?? botName(++made, extra));
  // Newcomers join the smallest team.
  const joins =
    lobby && !mine && free > 0
      ? l.teams.reduce((a, t, i) => (t.length < l.teams[a].length ? i : a), 0)
      : -1;
  const control = (p: TablePlayer, team: number) => {
    if (!moves || p.id === me) return null;
    // With the other team full, anyone may choose whom to trade places with.
    if (team !== mine!.team && l.most > 1 && l.teams[team].length >= l.most)
      return (
        <RowButton
          icon="swap"
          label={`Trade places with ${p.name}`}
          disabled={busy}
          onClick={() => move({ team, with: p.id })}
        />
      );
    if (!hosts) return null;
    const to = (team + 1) % n;
    return (
      <RowButton
        icon="swap"
        label={`Move ${p.name} to ${names[to]}`}
        disabled={busy}
        onClick={() => move({ team: to, player: p.id })}
      />
    );
  };
  return (
    <SeatSection
      title="Teams"
      aside={
        hosts && people > 1 ? (
          <TextButton
            className="text-link teams-shuffle"
            disabled={busy}
            onClick={() => move({ shuffle: true })}
          >
            <Icon name="shuffle" size={14} />
            Shuffle
          </TextButton>
        ) : (
          `${people} of ${most}`
        )
      }
    >
      <div className="teams">
        {names.map((_, team) =>
          group(
            team,
            teamSeats(team, l.seats, n).map((s, i) => {
              const p = filled[s];
              if (typeof p !== 'string') return row(p, control(p, team));
              if (team === joins && i === l.teams[team].length) return <OpenSeat key={s} mine />;
              return table.bots ? bot(p) : <OpenSeat key={s} />;
            }),
          ),
        )}
      </div>
      {lobby && hosts && mine && table.bots && (
        <BotOptions
          table={table}
          manifest={manifest}
          set={(bots) => act('setup', { bots })}
          seated
        />
      )}
      <Problem>{error}</Problem>
    </SeatSection>
  );
}
