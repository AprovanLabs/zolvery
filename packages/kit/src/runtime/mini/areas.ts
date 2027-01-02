// Checks the cues a view carries for each area.
import type { MiniCueKind, MiniCues } from '../../mini/areas';
import { check, isObject, own } from '../check';
import { checkBoard } from './areas/board';
import { checkCouncil } from './areas/council';
import { checkInterlude } from './areas/interlude';
import { checkPath } from './areas/path';
import { checkTable } from './areas/table';

const CHECKS: { [K in MiniCueKind]-?: (v: unknown) => NonNullable<MiniCues[K]> } = {
  board: checkBoard,
  path: checkPath,
  table: checkTable,
  council: checkCouncil,
  interlude: checkInterlude,
};

export const isCueKind = (v: unknown): v is MiniCueKind => typeof v === 'string' && own(CHECKS, v);

export function checkCue(v: unknown): MiniCues {
  check(isObject(v), 'cues must be an object');
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) if (isCueKind(k) && x != null) out[k] = CHECKS[k](x);
  return out as MiniCues;
}
