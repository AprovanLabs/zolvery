// How many play on each side of a game with a `squad`, and what computer teammates do.
import {
  type Manifest,
  type ManifestSquad,
  type Settings,
  SQUAD,
  SQUAD_CONTROLS,
  SQUAD_LABEL,
  SQUAD_NAMES,
  type SquadControl,
  squadAbout,
  squadControl,
} from 'zolvery/runtime';
import { plural } from '../app/format';
import { Cards } from '../app/ui';
import { sidesOf } from './model';
import { Disc, Seat } from './seats';

/** What the computer players beside people do, in a few words. */
function squadRole(c: SquadControl, count: number, mine = true) {
  if (c === 'fixed') return count === 1 ? 'Permanent teammate' : 'Permanent teammates';
  return `${mine ? 'You can' : 'People can'} switch into ${count === 1 ? 'them' : 'any of them'}`;
}

/** Every computer player on one side of a squad, in one row. */
export function SquadSeat({
  squad,
  control,
  people,
  mine,
  level,
}: {
  squad: ManifestSquad;
  control: SquadControl;
  /** People on this side. */
  people: number;
  /** Whether the viewer plays on this side. */
  mine: boolean;
  level?: string;
}) {
  const n = squad.size - people;
  if (n <= 0) return null;
  const what = people ? 'computer teammate' : 'computer player';
  return (
    <Seat
      kind="bot"
      face={<Disc icon="computer" />}
      name={<span>{plural(n, what)}</span>}
      status={people ? squadRole(control, n, mine) : level && `${level} computer team`}
    />
  );
}

/** "3 v 3". */
export const squadSides = (m: Manifest) => sidesOf(m, m.squad!.size * m.teams!.length);

const Dots = ({ size, people }: { size: number; people: number }) => (
  <span className="squad-dots" aria-hidden="true">
    {Array.from({ length: size }, (_, i) => (
      <i key={i} data-person={i < people || undefined} />
    ))}
  </span>
);

/** How many play on each side before a match is arranged. */
export function SquadLineup({
  manifest: m,
  alone,
}: {
  manifest: Manifest;
  /** True when one person plays against the computer. */
  alone?: boolean;
}) {
  const q = m.squad!;
  const mates = q.size - 1;
  return (
    <div className="squad">
      <div className="squad-head">
        <span>Players on each side</span>
        <b>{squadSides(m)}</b>
      </div>
      {alone ? (
        <ul className="squad-sides">
          <li>
            <Dots size={q.size} people={1} />
            You and {plural(mates, 'computer teammate')}
          </li>
          <li>
            <Dots size={q.size} people={0} />
            {plural(q.size, 'computer opponent')}
          </li>
        </ul>
      ) : (
        <p>Computer teammates fill every spot people leave open.</p>
      )}
      {q.extra && <p>{q.extra}</p>}
    </div>
  );
}

/**
 * Chooses whether people switch into computer teammates. Without `onChange`,
 * or in a game played only one way, it says how they play.
 */
export function SquadChoice({
  squad: q,
  value,
  onChange,
  people,
  extra,
}: {
  squad: ManifestSquad;
  value: Settings;
  /** True to add the note on players nobody controls. */
  extra?: boolean;
  onChange?: (value: Settings) => void;
  /** People on each side, when known. */
  people?: readonly number[];
}) {
  const c = squadControl(q, value);
  const note = extra && q.extra && <p>{q.extra}</p>;
  if (people && !people.some((n) => n > 0 && n < q.size))
    return (
      <div className="squad">
        <p>Every spot beside a person is taken, so each person keeps one player.</p>
        {note}
      </div>
    );
  if (!q.choice || !onChange)
    return (
      <div className="squad">
        <div className="squad-head">
          <span>{SQUAD_LABEL}</span>
          <b>{SQUAD_NAMES[c]}</b>
        </div>
        <p>{squadAbout(q, c)}</p>
        {note}
      </div>
    );
  return (
    <div className="squad">
      <div className="squad-head" aria-hidden="true">
        <span>{SQUAD_LABEL}</span>
      </div>
      <Cards<SquadControl>
        label={SQUAD_LABEL}
        value={c}
        options={SQUAD_CONTROLS.map((v) => ({
          value: v,
          label: SQUAD_NAMES[v],
          about: squadAbout(q, v),
        }))}
        onChange={(v) => v !== c && onChange({ ...value, [SQUAD]: v })}
      />
      {note}
    </div>
  );
}
