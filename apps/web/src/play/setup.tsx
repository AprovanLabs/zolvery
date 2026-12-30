// Setup controls drawn from a game's manifest.
import { useEffect, useState } from 'react';
import type { Manifest, Setting, Settings, SettingValue } from 'zolvery/runtime';
import { SelectRow, SwitchRow } from '../app/ui';
import { type Choices, countsFor, type Opponent, opponentsFor } from './model';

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

/** One row per setting a game declares. */
export function SettingsForm({
  defs,
  value,
  onChange,
}: {
  defs: Record<string, Setting>;
  value: Settings;
  onChange: (value: Settings) => void;
}) {
  return Object.entries(defs).map(([id, def]) => {
    const set = (v: SettingValue) => onChange({ ...value, [id]: v });
    const v = value[id] ?? def.default;
    switch (def.type) {
      case 'choice':
        return (
          <SelectRow
            key={id}
            label={def.label}
            value={String(v)}
            options={def.options}
            onChange={set}
          />
        );
      case 'number':
        return <NumberRow key={id} def={def} value={Number(v)} onChange={set} />;
      default:
        return <SwitchRow key={id} label={def.label} on={Boolean(v)} onChange={set} />;
    }
  });
}

/** Whether a table has anything to choose. */
export const hasChoices = (m: Manifest, online = false) =>
  countsFor(m, online).length > 1 ||
  (m.seats.max > 1 && opponentsFor(m, online).length > 1) ||
  Object.keys(m.settings).length > 0;

/** Seats, opponent, and settings for one person's table. */
export function SetupForm({
  manifest,
  value,
  onChange,
  online = false,
}: {
  manifest: Manifest;
  value: Choices;
  onChange: (value: Choices) => void;
  online?: boolean;
}) {
  const counts = countsFor(manifest, online);
  const opponents = opponentsFor(manifest, online);
  return (
    <>
      {counts.length > 1 && (
        <SelectRow
          label="Seats"
          value={value.count}
          options={counts.map((n) => ({ value: n, label: n === 1 ? 'Solo' : `${n} seats` }))}
          onChange={(count) => onChange({ ...value, count })}
        />
      )}
      {value.count > 1 && opponents.length > 1 && (
        <SelectRow<Opponent>
          label={value.count > 2 ? 'Opponents' : 'Opponent'}
          value={value.opponent}
          options={opponents}
          onChange={(opponent) => onChange({ ...value, opponent })}
        />
      )}
      <SettingsForm
        defs={manifest.settings}
        value={value.settings}
        onChange={(settings) => onChange({ ...value, settings })}
      />
    </>
  );
}
