// How seats and teams look wherever players are listed.
import type { ReactNode } from 'react';
import { Icon, RowButton, TextButton } from '../app/ui';
import './seats.css';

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
    <li className="seat" data-replay="block" data-kind={kind}>
      {face}
      <span className="seat-who">
        {name}
        {status && <small>{status}</small>}
      </span>
      {children}
    </li>
  );
}

/** A part of a page that holds seats, with a count or a control beside its title. */
export const SeatSection = ({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) => (
  <section className="seats-section">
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

/** A plain face holding an icon, or a letter or number given as `children`. */
export const Disc = ({
  icon,
  children,
}: {
  icon?: 'computer' | 'plus' | 'person';
  children?: ReactNode;
}) => (
  <span className="seat-disc" aria-hidden="true">
    {icon ? <Icon name={icon} /> : children}
  </span>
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

/** Takes whoever holds a seat out of it. */
export const RemoveButton = ({
  label,
  hint = 'Remove',
  disabled,
  onClick,
}: {
  label: string;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
}) => <RowButton icon="close" label={label} hint={hint} disabled={disabled} onClick={onClick} />;

/** The color and shape of a team. */
const TeamMark = ({ team }: { team: number }) => (
  <span className="teams-mark" data-team={team} aria-hidden />
);

/** One group of `Seat`s for each team. */
export const TeamList = ({
  names,
  framed,
  action,
  seats,
}: {
  names: readonly string[];
  framed?: boolean;
  /** Stands at the end of a team's heading. */
  action?: (team: number) => ReactNode;
  seats: (team: number) => ReactNode;
}) => (
  <div className="teams">
    {names.map((name, team) => (
      <SeatGroup
        key={team}
        mark={<TeamMark team={team} />}
        title={name}
        action={action?.(team)}
        framed={framed}
      >
        {seats(team)}
      </SeatGroup>
    ))}
  </div>
);

/** Where teams are arranged: a `TeamList` under one title, with a way to deal them again. */
export const TeamSection = ({
  shuffle,
  also,
  count,
  disabled,
  children,
  ...list
}: Parameters<typeof TeamList>[0] & {
  shuffle?: () => void;
  /** Another control beside the shuffle. */
  also?: ReactNode;
  /** Shown beside the title when there is no shuffle. */
  count?: string;
  disabled?: boolean;
  /** Whatever belongs under the teams. */
  children?: ReactNode;
}) => {
  const deal = shuffle && (
    <TextButton className="text-link teams-shuffle" disabled={disabled} onClick={shuffle}>
      <Icon name="shuffle" size={14} />
      Shuffle
    </TextButton>
  );
  return (
    <SeatSection
      title="Teams"
      aside={
        also ? (
          <div className="teams-tools">
            {also}
            {deal}
          </div>
        ) : (
          deal || count
        )
      }
    >
      <TeamList {...list} />
      {children}
    </SeatSection>
  );
};

/** Moves a player from team `from` to the next team. */
export function MoveButton({
  name,
  names,
  from,
  disabled,
  onMove,
}: {
  name: string;
  names: readonly string[];
  from: number;
  disabled?: boolean;
  onMove: (to: number) => void;
}) {
  const to = (from + 1) % names.length;
  return (
    <RowButton
      icon="swap"
      label={`Move ${name} to ${names[to]}`}
      disabled={disabled}
      onClick={() => onMove(to)}
    />
  );
}
