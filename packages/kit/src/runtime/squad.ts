// Squads: real-time team games that always field the same number of players
// on each side, with computer teammates in the places people leave. No DOM.
import type { Setting, Settings, SquadControl } from '../api';
import { check, isInt, isObject, isText, oneOf } from './check';
import type { Manifest, ManifestSquad } from './protocol';

/** The setting that carries players' choice of `SquadControl`. */
export const SQUAD = 'squad';
export const SQUAD_CONTROLS: readonly SquadControl[] = ['switch', 'fixed'];
export const SQUAD_LABEL = 'Computer teammates';
// Compiled into every game with a squad, so changing these words would close
// their open matches. People see `SQUAD_NAMES` from `squad-names.ts`.
const SQUAD_NAMES: Record<SquadControl, string> = {
  switch: 'Switch into them',
  fixed: 'Keep permanent',
};
const SQUAD_ABOUT: Record<SquadControl, string> = {
  switch: 'You can switch to any computer teammate, and you take over whoever gets the ball.',
  fixed: 'You keep one player all game. Computer teammates play on their own.',
};
const MOST = 12;

/** Validates a declared squad. `seats` is the most seats one team can hold. */
export function checkSquad(v: unknown, seats: number): ManifestSquad {
  check(isObject(v), 'squad must be an object');
  check(isInt(v.size, 2, MOST), `squad.size must be a whole number from 2 to ${MOST}`);
  check(v.size >= seats, `squad.size must fit the ${seats} seats a team can hold`);
  const out: ManifestSquad = {
    size: v.size,
    control: oneOf(v.control, SQUAD_CONTROLS, 'switch', 'squad.control'),
    choice: v.choice !== false,
  };
  check(v.choice === undefined || typeof v.choice === 'boolean', 'squad.choice is true or false');
  if (v.about !== undefined) {
    check(isObject(v.about), 'squad.about must be an object');
    const about: Partial<Record<SquadControl, string>> = {};
    for (const c of SQUAD_CONTROLS) {
      const text = v.about[c];
      if (text === undefined) continue;
      check(isText(text, 160), `squad.about.${c} must be at most 160 characters`);
      about[c] = text;
    }
    out.about = about;
  }
  if (v.extra !== undefined) {
    check(isText(v.extra, 100), 'squad.extra must be at most 100 characters');
    out.extra = v.extra;
  }
  return out;
}

/** Adds a checked squad to a manifest. */
export function withSquad(m: Manifest, squad: unknown): Manifest {
  if (squad === undefined) return m;
  check(m.teams && m.realtime, 'squad needs teams and realtime');
  return { ...m, squad: checkSquad(squad, m.seats.max / m.teams.length) };
}

export const squadSetting = (q: ManifestSquad): Setting => ({
  type: 'choice',
  label: SQUAD_LABEL,
  options: SQUAD_CONTROLS.map((value) => ({ value, label: SQUAD_NAMES[value] })),
  default: q.control,
});

/** The control chosen for a match. */
export const squadControl = (q: ManifestSquad, settings?: Settings): SquadControl =>
  q.choice ? (SQUAD_CONTROLS.find((c) => c === settings?.[SQUAD]) ?? q.control) : q.control;

/** What a choice means in this game. */
export const squadAbout = (q: ManifestSquad, c: SquadControl) => q.about?.[c] ?? SQUAD_ABOUT[c];
