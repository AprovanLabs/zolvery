// Setup controls drawn from a game's manifest.
import { type ReactNode, useState } from 'react';
import type {
  Manifest,
  MatchHost,
  Observation,
  Setting,
  Settings,
  SettingValue,
  Speed,
  Strength,
} from 'zolvery/runtime';
import { SQUAD } from 'zolvery/runtime';
import { prefer, SPEED_OPTIONS, useSpeed } from '../app/prefer';
import { More, NumberRow, SelectRow, SwitchRow } from '../app/ui';
import { GroupButton, GroupForm } from './group';
import { type Choices, countsFor, LEVELS, opponentsFor, seatWords, sidesOf } from './model';
import { SquadChoice, SquadLineup } from './squad';

/** Settings shown before the rest fold away. */
const SHOWN = 3;

/**
 * One row per setting a game declares. `fold` tucks away the tail of a long
 * list, along with any rows that come `after` it.
 */
export function SettingsForm({
  defs,
  value,
  onChange,
  fold = false,
  after,
  manifest,
  alone,
}: {
  defs: Record<string, Setting>;
  /** The game whose `squad`, if any, leads the form. */
  manifest?: Manifest;
  /** True when one person plays against the computer. */
  alone?: boolean;
  value: Settings;
  onChange: (value: Settings) => void;
  fold?: boolean;
  after?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const squad = manifest?.squad;
  const list = Object.entries(defs).filter(([id]) => !squad || id !== SQUAD);
  const folded = fold && !all && list.length > SHOWN + 1;
  const lead = squad && (
    <>
      <SquadLineup manifest={manifest} alone={alone} />
      <SquadChoice squad={squad} value={value} onChange={onChange} />
    </>
  );
  const rows = (folded ? list.slice(0, SHOWN) : list).map(([id, def]) => {
    const set = (v: SettingValue) => onChange({ ...value, [id]: v });
    const v = value[id] ?? def.default;
    const text = { label: def.label, hint: def.description };
    switch (def.type) {
      case 'choice':
        return (
          <SelectRow key={id} {...text} value={String(v)} options={def.options} onChange={set} />
        );
      case 'number':
        return (
          <NumberRow
            key={id}
            {...text}
            value={Number(v)}
            min={def.min}
            max={def.max}
            onChange={set}
          />
        );
      default:
        return <SwitchRow key={id} {...text} on={Boolean(v)} onChange={set} />;
    }
  });
  if (!folded)
    return (
      <>
        {lead}
        {rows}
        {after}
      </>
    );
  return (
    <>
      {lead}
      {rows}
      <More onClick={() => setAll(true)}>More settings</More>
    </>
  );
}

/** Whether computer players take turns in this game, so their speed matters. */
export const paced = (m: Manifest) => m.hasBot && m.seats.max > 1 && !m.realtime;

/** How quickly computer players take their turns, in every game. */
export function SpeedRow() {
  return (
    <SelectRow<Speed>
      label="Computer speed"
      value={useSpeed()}
      options={SPEED_OPTIONS}
      onChange={(speed) => prefer({ speed })}
    />
  );
}

/** Whether a table has anything to choose. */
export const hasChoices = (m: Manifest, online = false) =>
  !!m.group ||
  !!m.squad ||
  countsFor(m, online).length > 1 ||
  (m.seats.max > 1 && opponentsFor(m, online).length > 1) ||
  Object.keys(m.settings).length > 0;

const RIVALS = [
  { value: 'computer', label: 'Computer' },
  { value: 'person', label: 'Pass and play' },
] as const;

/** Players, opponent, and settings for one person's table. */
export function SetupForm({
  manifest,
  value,
  onChange,
  online = false,
  speed = false,
}: {
  manifest: Manifest;
  value: Choices;
  onChange: (value: Choices) => void;
  /** True when the table can't be shared on one device. */
  online?: boolean;
  /** True to offer the player's choice of computer speed. */
  speed?: boolean;
}) {
  const counts = countsFor(manifest, online);
  const [level, setLevel] = useState<Strength>(
    value.opponent === 'person' ? 'medium' : value.opponent,
  );
  const both = manifest.hasBot && opponentsFor(manifest, online).includes('person');
  const words = seatWords(manifest, value.count);
  const settings = (
    <SettingsForm
      fold
      manifest={manifest}
      alone={value.opponent !== 'person'}
      defs={manifest.settings}
      value={value.settings}
      onChange={(settings) => onChange({ ...value, settings })}
      after={
        speed && paced(manifest) && value.count > 1 && value.opponent !== 'person' && <SpeedRow />
      }
    />
  );
  if (manifest.group && value.group)
    return (
      <GroupForm
        limits={manifest.group}
        value={value.group}
        onChange={(group) => onChange({ ...value, group })}
      >
        {settings}
      </GroupForm>
    );
  return (
    <>
      {manifest.squad && settings}
      {counts.length > 1 && (
        <SelectRow
          label="Players"
          value={value.count}
          options={counts.map((n) => ({
            value: n,
            label: n === 1 ? 'Solo' : sidesOf(manifest, n),
          }))}
          onChange={(count) => onChange({ ...value, count })}
        />
      )}
      {value.count > 1 && both && (
        <SelectRow<(typeof RIVALS)[number]['value']>
          label={words.others}
          value={value.opponent === 'person' ? 'person' : 'computer'}
          options={RIVALS}
          onChange={(r) => onChange({ ...value, opponent: r === 'person' ? 'person' : level })}
        />
      )}
      {value.count > 1 && manifest.hasBot && value.opponent !== 'person' && (
        <SelectRow<Strength>
          label={words.level}
          value={value.opponent}
          options={LEVELS}
          onChange={(opponent) => {
            setLevel(opponent);
            onChange({ ...value, opponent });
          }}
        />
      )}
      {!manifest.squad && settings}
    </>
  );
}

/** Changes the group and settings of a match under way. */
export const RegroupButton = (props: {
  manifest: Manifest;
  host: MatchHost;
  plain?: boolean;
  onChanged?: (o: Observation) => void;
}) => (
  <GroupButton
    {...props}
    form={(defs, value, onChange) => <SettingsForm defs={defs} value={value} onChange={onChange} />}
  />
);
