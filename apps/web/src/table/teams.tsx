// Choosing teams at a table of a game with `teams`.
import type { ReactNode } from 'react';
import { botName, lineupSeats, type TablePlayer } from 'zolvery/platform';
import {
  type Manifest,
  mustTrade,
  type Settings,
  smallestTeam,
  squadControl,
  teamSeats,
} from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { api, useSession } from '../app/api';
import { Button, Problem, RowButton } from '../app/ui';
import { levelName } from '../play/model';
import { MoveButton, OpenSeat, TeamList, TeamSection } from '../play/seats';
import { SquadChoice, SquadSeat, squadSides } from '../play/squad';
import { path } from './connection';
import { hostsTable, seatingOf, teamsAt } from './seating';
import { BotOptions, BotSeat, type ListProps, PlayerSeat } from './seats';

/**
 * The players of a table grouped by team, with controls to change teams
 * between matches. Renders nothing for a game without `teams`.
 */
export function TeamSwitcher({
  manifest,
  fixed,
  ...list
}: ListProps & {
  manifest: Manifest;
  /** True where a preset settles the settings. */
  fixed?: boolean;
}) {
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
  const moves = !!mine && !playing && !table.matched;
  const act = (action: 'team' | 'setup' | 'settings', body: object) =>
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

  const squad = manifest.squad;
  const settings = (playing && table.match?.observation.settings) || table.settings;
  /** What computer teammates do in a squad. */
  const squadRows = (counts: number[]) => {
    if (!squad) return null;
    const edits = !fixed && !playing && hosts && !!mine;
    return (
      <div className="table-settings options">
        <SquadChoice
          squad={squad}
          value={settings}
          people={counts}
          extra
          onChange={edits ? (next: Settings) => act('settings', { settings: next }) : undefined}
        />
      </div>
    );
  };
  const rest = (team: number, count: number) =>
    squad && (
      <SquadSeat
        key="squad"
        squad={squad}
        control={squadControl(squad, settings)}
        people={count}
        mine={mine?.team === team}
        level={table.bots ? levelName(table.bots.strength) : undefined}
      />
    );

  const seats = table.match?.observation.seats;
  if (playing && seats) {
    const counts = names.map(
      (_, team) => teamSeats(team, seats.length, n).filter((s) => !seats[s].bot).length,
    );
    return (
      <>
        <TeamList
          names={names}
          seats={(team) => [
            ...table.players.filter((p) => p.team === team).map((p) => row(p)),
            ...(squad
              ? [rest(team, counts[team])]
              : teamSeats(team, seats.length, n)
                  .filter((s) => seats[s].bot)
                  .map((s) => bot(seats[s].name))),
          ]}
        />
        {squadRows(counts)}
      </>
    );
  }

  const { people, most, free } = seatingOf(manifest, table);
  const l = teamsAt(manifest, table);
  const extra = l.seats - people;
  let made = 0;
  const filled = lineupSeats(l).map((p) => p ?? botName(++made, extra));
  // Newcomers join the smallest team.
  const joins = lobby && !mine && free > 0 ? smallestTeam(l.teams.map((t) => t.length)) : -1;
  // Places drawn for people, taken or still open.
  const counts = l.teams.map((t, team) =>
    table.bots ? t.length + (team === joins ? 1 : 0) : l.seats / n,
  );
  const split = l.teams.flatMap((t, k) => t.map(() => k));
  const control = (p: TablePlayer, team: number) => {
    if (!moves || p.id === me) return null;
    // With the other team full, anyone may choose whom to trade places with.
    if (l.most > 1 && mustTrade(split, split.indexOf(mine!.team!), team, { most: l.most }))
      return (
        <RowButton
          icon="swap"
          label={`Trade places with ${p.name}`}
          disabled={busy}
          onClick={() => move({ team, with: p.id })}
        />
      );
    if (!hosts) return null;
    return (
      <MoveButton
        name={p.name}
        names={names}
        from={team}
        disabled={busy}
        onMove={(to) => move({ team: to, player: p.id })}
      />
    );
  };
  return (
    <TeamSection
      names={names}
      framed={lobby}
      disabled={busy}
      shuffle={hosts && people > 1 ? () => move({ shuffle: true }) : undefined}
      count={`${people} of ${most}`}
      also={squad && <span className="teams-size">{squadSides(manifest)}</span>}
      action={(team) =>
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
      seats={(team) => {
        const drawn = teamSeats(team, l.seats, n).map((s, i) => {
          const p = filled[s];
          if (typeof p !== 'string') return row(p, control(p, team));
          if (team === joins && i === l.teams[team].length) return <OpenSeat key={s} mine />;
          return table.bots ? !squad && bot(p) : <OpenSeat key={s} />;
        });
        return squad ? [...drawn, rest(team, counts[team])] : drawn;
      }}
    >
      {squadRows(counts)}
      {lobby && hosts && mine && table.bots && (
        <BotOptions
          table={table}
          manifest={manifest}
          set={(bots) => act('setup', { bots })}
          seated
        />
      )}
      <Problem>{error}</Problem>
    </TeamSection>
  );
}
