// The island each war of Crooked Front is fought over.
import { chokepoints, type HexShape, hexMap, routes } from 'zolvery';

/** Fields on every island. */
export const FIELDS = 25;
/** Fields of the shore, the island's southernmost row. */
export const SHORE = 4;
/** Fields the raiders hold at the start. */
export const WILDS = FIELDS - SHORE;

/** The same island mirrored left to right. */
export const mirror = (coast: string) =>
  coast
    .split('/')
    .map((row) => [...row].reverse().join(''))
    .join('/');

export interface Isle {
  hex: HexShape;
  near: number[][];
  /** The shore. */
  home: number[];
  /** Every field the raiders hold at the start. */
  wilds: number[];
  /** Steps from the shore. */
  far: readonly number[];
  /** How many fields hang on each field alone, as at the neck of a peninsula. */
  neck: number[];
  isShore(c: number): boolean;
  canAttack(land: readonly number[], c: number): boolean;
  targets(land: readonly number[]): number[];
  /** Raider fields left with no raider neighbor once `c` is taken. */
  cutOff(land: readonly number[], c: number): number[];
}

function build(coast: string): Isle {
  const { hex } = hexMap(coast.split('/'), '~');
  const near = hex.cells.map((c) => hex.neighbors(c));
  const isShore = (c: number) => c >= WILDS;
  const home = hex.cells.filter(isShore);
  const wilds = hex.cells.filter((c) => !isShore(c));
  const neck = hex.fill(0);
  for (const { cell, cut } of chokepoints(hex, (c) => !isShore(c))) neck[cell] = cut;
  const canAttack = (land: readonly number[], c: number) =>
    land[c] === 0 && near[c].some((j) => land[j] === 1);
  return {
    hex,
    near,
    home,
    wilds,
    far: routes(hex, home).steps,
    neck,
    isShore,
    canAttack,
    targets: (land) => wilds.filter((c) => canAttack(land, c)),
    cutOff: (land, c) =>
      near[c].filter((j) => !land[j] && near[j].every((k) => k === c || land[k] === 1)),
  };
}

const built = new Map<string, Isle>();
/** Reads an island from its coast, remembering the few in use. */
export function isleOf(coast: string): Isle {
  let isle = built.get(coast);
  if (!isle) {
    if (built.size >= 8) built.clear();
    isle = build(coast);
    built.set(coast, isle);
  }
  return isle;
}
