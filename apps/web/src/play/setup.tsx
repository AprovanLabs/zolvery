// Setup controls drawn from a game's manifest.
import { useEffect, useState } from 'react';
import type { Manifest, Setting, Settings, SettingValue, Speed, Strength } from 'zolvery/runtime';
import { prefer, SPEED_OPTIONS, useSpeed } from '../app/prefer';
import { ChoiceRow, More, SelectRow, SwitchRow } from '../app/ui';
import { type Choices, countsFor, LEVELS, opponentsFor, sidesOf } from './model';

function NumberRow({
  def,
  value,
  onChange,
}: {
  def: Extract<Setting, { type: 'number' }>;
  value: number;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = draft.trim() === '' ? value : Number(draft);
    const next = Number.isFinite(n) ? Math.min(def.max, Math.max(def.min, n)) : value;
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <label className="kv pick-row">
      <span>{def.label}</span>
      <input
        className="pick-number"
        type="number"
        inputMode="decimal"
        min={def.min}
        max={def.max}
        step="any"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  );
}

/** Settings shown before the rest fold away. */
const SHOWN = 3;

/** One row per setting a game declares. `open` shows short choices side by side. */
export function SettingsForm({
  defs,
  value,
  onChange,
  open = false,
}: {
  defs: Record<string, Setting>;
  value: Settings;
  onChange: (value: Settings) => void;
  open?: boolean;
}) {
  const Row = open ? ChoiceRow<string> : SelectRow<string>;
  const [all, setAll] = useState(false);
  const list = Object.entries(defs);
  const folded = open && !all && list.length > SHOWN + 1;
  const rows = (folded ? list.slice(0, SHOWN) : list).map(([id, def]) => {
    const set = (v: SettingValue) => onChange({ ...value, [id]: v });
    const v = value[id] ?? def.default;
    switch (def.type) {
      case 'choice':
        return (
          <Row key={id} label={def.label} value={String(v)} options={def.options} onChange={set} />
        );
      case 'number':
        return <NumberRow key={id} def={def} value={Number(v)} onChange={set} />;
      default:
        return <SwitchRow key={id} label={def.label} on={Boolean(v)} onChange={set} />;
    }
  });
  if (!folded) return rows;
  return (
    <>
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
    <ChoiceRow<Speed>
      label="Computer speed"
      value={useSpeed()}
      options={SPEED_OPTIONS}
      onChange={(speed) => prefer({ speed })}
    />
  );
}

/** Whether a table has anything to choose. */
export const hasChoices = (m: Manifest, online = false) =>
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
  const taken = Object.values(manifest.settings).some((d) => /difficulty/i.test(d.label));
  const many = value.count > 2;
  return (
    <>
      {counts.length > 1 && (
        <ChoiceRow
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
        <ChoiceRow<(typeof RIVALS)[number]['value']>
          label={many ? 'Opponents' : 'Opponent'}
          value={value.opponent === 'person' ? 'person' : 'computer'}
          options={RIVALS}
          onChange={(r) => onChange({ ...value, opponent: r === 'person' ? 'person' : level })}
        />
      )}
      {value.count > 1 && manifest.hasBot && value.opponent !== 'person' && (
        <ChoiceRow<Strength>
          label={taken ? 'Computer level' : 'Difficulty'}
          value={value.opponent}
          options={LEVELS}
          onChange={(opponent) => {
            setLevel(opponent);
            onChange({ ...value, opponent });
          }}
        />
      )}
      {speed && paced(manifest) && value.count > 1 && value.opponent !== 'person' && <SpeedRow />}
      <SettingsForm
        open
        defs={manifest.settings}
        value={value.settings}
        onChange={(settings) => onChange({ ...value, settings })}
      />
    </>
  );
}
