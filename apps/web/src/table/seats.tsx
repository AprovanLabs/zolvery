// The seats at a table: who holds them, which are open, and the computer players a host adds.
import type { ReactNode } from 'react';
import {
  botName,
  botsFor,
  profilePath,
  type Table,
  type TableBots,
  type TablePlayer,
} from 'zolvery/platform';
import { type Manifest, type Strength, seatCounts, tableMinimum } from 'zolvery/runtime';
import { api, useSession } from '../app/api';
import { plural } from '../app/format';
import { recall, remember } from '../app/memory';
import { Slot } from '../app/registry';
import { Link } from '../app/router';
import { Avatar, Button, ChoiceRow, Icon, RowButton, SelectRow } from '../app/ui';
import { LEVELS, levelName, sidesOf } from '../play/model';
import { paced, SpeedRow } from '../play/setup';
import { path } from './connection';
import { addBot, dropBot, hostsTable, openSeats, seatingOf, takesBots, teamsAt } from './seating';

/** One seat: a face, a name with a word about it beneath, and controls at the end. */
export function Seat({
  face,
  name,
  status,
  kind,
  children,
}: {
  face: ReactNode;
  name: ReactNode;
  status?: ReactNode;
  kind?: 'away' | 'bot' | 'open' | 'mine';
  /** Controls at the end of the row. */
  children?: ReactNode;
}) {
  return (
    <li className="seat" data-kind={kind}>
      {face}
      <span className="seat-who">
        {name}
        {status && <small>{status}</small>}
      </span>
      {children}
    </li>
  );
}

/** A part of the lobby that holds seats, with a count or a control beside its title. */
export const SeatSection = ({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) => (
  <section className="table-part seats-section">
    <h3 className="section-title">
      {title}
      {typeof aside === 'string' ? <span>{aside}</span> : aside}
    </h3>
    {children}
  </section>
);

/** A list of `Seat`s. A `title`, `mark`, and `action` head one group among several, such as a team. */
export function SeatGroup({
  label,
  mark,
  title,
  action,
  framed,
  after,
  children,
}: {
  /** Names the list. Defaults to a plain `title`. */
  label?: string;
  /** Stands before the title. */
  mark?: ReactNode;
  title?: string;
  action?: ReactNode;
  /** Draws a border around the group. */
  framed?: boolean;
  /** Whatever belongs under the seats, inside the same border. */
  after?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="seats" data-framed={framed || undefined}>
      {title && (
        <div className="seats-head">
          {mark}
          <h4>{title}</h4>
          {action}
        </div>
      )}
      <ul className="table-players" aria-label={label ?? title ?? 'Players'}>
        {children}
      </ul>
      {after}
    </div>
  );
}

const Disc = ({ icon }: { icon?: 'computer' | 'plus' | 'person' }) => (
  <span className="seat-disc" aria-hidden="true">
    {icon && <Icon name={icon} />}
  </span>
);

/** Bots at the table now, or those that will join the next match. */
function botsAt(table: Table, joining: boolean): string[] {
  if (table.status === 'playing')
    return table.match?.observation.seats.filter((s) => s.bot).map((s) => s.name) ?? [];
  // Someone about to join sees the seat they would take.
  const n = botsFor(table.players.length + (joining ? 1 : 0), table.bots);
  return Array.from({ length: n }, (_, i) => botName(i + 1, n));
}

/** More computer players than this share one row before a game. */
const FOLDS = 3;

export interface ListProps {
  table: Table;
  me: string | null;
  changed: () => void;
}

/** The seat of one person at a table, with what others may do about them. */
export function PlayerSeat({
  table,
  me,
  changed,
  player: p,
  children,
}: ListProps & { player: TablePlayer; children?: ReactNode }) {
  const { actor } = useSession();
  const together = table.players.some((x) => x.id === me);
  const hosts = hostsTable(actor, table);
  // Being away is expected where turns take days.
  const away = !table.pace && !p.here && p.id !== me;
  const status =
    table.status !== 'waiting' && p.ready
      ? 'Ready'
      : away
        ? 'Away'
        : table.status === 'waiting' && p.id === table.host
          ? 'Host'
          : '';
  return (
    <Seat
      kind={away ? 'away' : undefined}
      face={<Avatar name={p.name} player={p.guest ? undefined : p.id} />}
      name={<Link to={profilePath(p.id)}>{p.id === me ? 'You' : p.name}</Link>}
      status={[p.guest && 'Guest', status].filter(Boolean).join(' · ')}
    >
      {children}
      {p.id !== me && (
        <Slot
          name="table.player"
          props={{
            player: { id: p.id, name: p.name },
            together,
            playing: table.status === 'playing',
            changed,
            ...(hosts && p.guest
              ? { remove: () => api(`${path(table.id)}/remove`, { player: p.id }) }
              : {}),
          }}
        />
      )}
    </Seat>
  );
}

/** The seat of a computer player at a table. */
export const BotSeat = ({
  table,
  name,
  status,
  children,
}: {
  table: Table;
  name: string;
  status?: string;
  children?: ReactNode;
}) => (
  <Seat
    kind="bot"
    face={<Disc icon="computer" />}
    name={<span>{name}</span>}
    status={status ?? (table.bots ? `${levelName(table.bots.strength)} computer` : 'Computer')}
  >
    {children}
  </Seat>
);

/** A free seat, or with `mine` the one the viewer is about to take. */
export const OpenSeat = ({ mine, children }: { mine?: boolean; children?: ReactNode }) =>
  mine ? (
    <Seat kind="mine" face={<Disc icon="person" />} name={<span>Your seat</span>} />
  ) : (
    <Seat
      kind="open"
      face={<Disc icon={children ? 'plus' : undefined} />}
      name={<span>Open seat</span>}
    >
      {children}
    </Seat>
  );

/** A `Seat` for everyone at the table. */
function Taken({
  lobby,
  joining,
  drop,
  all,
  busy,
  ...list
}: ListProps & {
  lobby?: boolean;
  joining?: boolean;
  drop?: () => void;
  /** True when dropping one computer player sends them all away. */
  all?: boolean;
  busy?: boolean;
}) {
  const { table } = list;
  const bots = botsAt(table, !!joining);
  const folded = lobby && bots.length > FOLDS;
  const drops = (b: string) =>
    !folded ? `Remove ${b}` : all ? 'Remove computer players' : 'Remove one computer player';
  return (
    <>
      {table.players.map((p) => (
        <PlayerSeat key={p.id} {...list} player={p} />
      ))}
      {(folded ? [`${bots.length} computer players`] : bots).map((b) => (
        <BotSeat
          key={folded ? 'bots' : b}
          table={table}
          name={b}
          status={folded ? `${bots[0]} to ${bots.at(-1)}` : undefined}
        >
          {drop && (
            <RowButton
              icon="close"
              label={drops(b)}
              hint={folded ? drops(b) : 'Remove'}
              disabled={busy}
              onClick={drop}
            />
          )}
        </BotSeat>
      ))}
    </>
  );
}

/** Everyone at a table during or after a game. */
export const PlayerList = (props: ListProps) => (
  <SeatGroup>
    <Taken {...props} />
  </SeatGroup>
);

const LEVEL = 'table.level';
const lastLevel = (): Strength =>
  LEVELS.find((l) => l.value === recall<string>(LEVEL))?.value ?? 'medium';

/** Rows on how well and how many computer players play, for the host. */
export function BotOptions({
  table,
  manifest: m,
  set,
  seated,
}: {
  table: Table;
  manifest: Manifest;
  set: (bots: TableBots | null) => void;
  /** True where they are added and removed from the seats themselves, so the rows stand alone. */
  seated?: boolean;
}) {
  const bots = table.bots;
  const low = Math.max(tableMinimum(m), Math.min(m.seats.max, table.players.length + 1));
  const high = m.seats.max;
  const first = addBot(m, table);
  // Computer players always fill a team table's empty seats.
  const least = m.teams && bots ? teamsAt(m, table, { ...bots, seats: 0 }).seats : 0;
  const sizes = m.teams ? seatCounts(m).filter((v) => v >= least) : [];
  if (!bots && !first) return null;
  const rows = (
    <>
      <ChoiceRow<Strength | 'off'>
        label="Computer players"
        value={bots?.strength ?? 'off'}
        options={seated || m.teams ? LEVELS : [{ value: 'off', label: 'Off' }, ...LEVELS]}
        onChange={(s) => {
          if (s === 'off') return set(null);
          remember(LEVEL, s);
          set(bots ? { ...bots, strength: s } : addBot(m, table, s));
        }}
      />
      {bots && sizes.length > 1 && (
        <ChoiceRow
          label="Team size"
          value={teamsAt(m, table).seats}
          options={sizes.map((v) => ({ value: v, label: sidesOf(m, v) }))}
          onChange={(n) => set({ ...bots, seats: n })}
        />
      )}
      {bots && !m.teams && high > low && (!seated || high - low > 2) && (
        <SelectRow
          label="Players in total"
          value={Math.max(low, bots.seats)}
          options={Array.from({ length: high - low + 1 }, (_, i) => ({
            value: low + i,
            label: String(low + i),
          }))}
          onChange={(n) => set({ ...bots, seats: n })}
        />
      )}
      {bots && paced(m) && <SpeedRow />}
    </>
  );
  return seated ? <div className="table-settings options">{rows}</div> : rows;
}

/** The seats of a table before play, with the open ones and the host's computer players. */
export function Seating({
  manifest: m,
  busy,
  set,
  ...list
}: ListProps & { manifest: Manifest; busy: boolean; set: (bots: TableBots | null) => void }) {
  const { table, me } = list;
  const { actor } = useSession();
  const { people, most, free, bots } = seatingOf(m, table);
  const seated = table.players.some((p) => p.id === me);
  const joining = !seated && free > 0;
  const fills =
    seated && table.status === 'waiting' && hostsTable(actor, table) && takesBots(m, table);
  const { drawn, more } = openSeats(m, table, joining, fills);
  const next = fills ? addBot(m, table, lastLevel()) : null;
  const adds = next ? botsFor(people, next) - bots : 0;
  const shown = Math.max(most, people + bots);
  return (
    <SeatSection title="Players" aside={`${people + bots} of ${shown}`}>
      <SeatGroup
        framed
        after={
          <>
            {more > 0 && <p className="seats-more">And {plural(more, 'more seat')}</p>}
            {fills && bots > 0 && <BotOptions table={table} manifest={m} set={set} seated />}
          </>
        }
      >
        <Taken
          {...list}
          lobby
          all={!dropBot(m, table)}
          joining={joining}
          busy={busy}
          drop={fills ? () => set(dropBot(m, table)) : undefined}
        />
        {Array.from({ length: drawn }, (_, i) => (
          <OpenSeat key={i} mine={joining && i === 0}>
            {next && i === 0 && (
              <Button small disabled={busy} onClick={() => set(next)}>
                <Icon name="computer" />
                {adds > 1 ? `Add ${adds} computers` : 'Add computer'}
              </Button>
            )}
          </OpenSeat>
        ))}
      </SeatGroup>
    </SeatSection>
  );
}
