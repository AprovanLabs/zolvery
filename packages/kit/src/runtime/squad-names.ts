// What people call each way computer teammates play. Kept on the host side,
// so the wording can change without touching any game's compiled rules.
import type { SquadControl } from '../api';
import type { Manifest } from './protocol';
import { SQUAD, SQUAD_CONTROLS } from './squad';

export const SQUAD_NAMES: Record<SquadControl, string> = {
  switch: 'Switch players',
  fixed: 'Keep permanent',
};

/** `m` with the current names on its squad setting. */
export function nameSquad(m: Manifest): Manifest {
  const def = m.squad?.choice ? m.settings[SQUAD] : undefined;
  if (def?.type !== 'choice') return m;
  const options = def.options.map((o) => {
    const c = SQUAD_CONTROLS.find((x) => x === o.value);
    return c ? { ...o, label: SQUAD_NAMES[c] } : o;
  });
  return { ...m, settings: { ...m.settings, [SQUAD]: { ...def, options } } };
}
