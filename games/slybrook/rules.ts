import { type Random, type Result, type RiverNet, refuse, riverNet, type Seat } from 'zolvery';
import { makeValley, type Valley } from './valley';

export const TURNS = 8;
export const FIELDS = 4;
/** Points later seats start with, to make up for planting second. */
export const HEAD_START: Record<number, number[]> = {
  2: [0, 2],
  3: [0, 2, 3],
  4: [0, 2, 3, 3],
};

export interface Last {
  seat: Seat;
  /** The gate flipped, or -1. */
  gate: number;
  /** The plot planted, or -1. */
  plot: number;
  gain: number;
}

export interface State {
  valley: Valley;
  /** Which way each point sends the water. */
  gates: number[];
  /** The owner of each plot plus one, or 0. */
  owner: number[];
  scores: number[];
  played: number;
  turn: Seat;
  last: Last | null;
}

let known: { key: string; net: RiverNet } | null = null;

/** The valley's river, read once for as long as the same valley is in play. */
export function netOf(v: Valley): RiverNet {
  const key = JSON.stringify(v.river);
  if (known?.key !== key) known = { key, net: riverNet(v.river) };
  return known.net;
}

export const seatsOf = (s: State) => s.scores.length;
export const over = (s: State) => s.played >= TURNS * seatsOf(s);
export const roundOf = (s: State) => Math.min(TURNS, Math.floor(s.played / seatsOf(s)) + 1);

export function start(seats: number, random: Random): State {
  const valley = makeValley(random, seats);
  return {
    valley,
    gates: valley.river.at.map(() => random.int(0, 1)),
    owner: valley.plots.map(() => 0),
    scores: HEAD_START[seats].slice(),
    played: 0,
    turn: 0,
    last: null,
  };
}

export function fieldsLeft(s: State, seat: Seat) {
  let left = FIELDS;
  for (const o of s.owner) if (o === seat + 1) left--;
  return left;
}

/** The gate flipped on the turn just before, which rests for one turn. */
export const lockedGate = (s: State) => (s.last && !over(s) ? s.last.gate : -1);

/** 1 for each channel the river runs through. */
export function water(s: State, gates: readonly number[] = s.gates): Uint8Array {
  const net = netOf(s.valley);
  const out = new Uint8Array(net.edgeCount);
  for (const e of net.flow(gates)) out[e] = 1;
  return out;
}

/** How many of a seat's fields the river passes. */
export function harvest(s: State, seat: Seat, wet = water(s)) {
  let n = 0;
  const { plots } = s.valley;
  for (let i = 0; i < plots.length; i++) if (s.owner[i] === seat + 1 && wet[plots[i][0]]) n++;
  return n;
}

function finish(s: State, gate: number, plot: number) {
  const seat = s.turn;
  const gain = harvest(s, seat);
  s.scores[seat] += gain;
  s.last = { seat, gate, plot, gain };
  s.played++;
  s.turn = s.played % seatsOf(s);
}

export function flip(s: State, gate: unknown) {
  const net = netOf(s.valley);
  if (!net.isCell(gate) || net.below(gate).length < 2) return refuse('Pick a gate');
  if (gate === lockedGate(s)) return refuse('That gate was just flipped. It rests for a turn');
  s.gates[gate] = s.gates[gate] ? 0 : 1;
  finish(s, gate, -1);
}

export function plant(s: State, plot: unknown) {
  if (typeof plot !== 'number' || !Number.isInteger(plot) || !s.valley.plots[plot])
    return refuse('Pick an open plot');
  if (s.owner[plot]) return refuse('That plot is taken');
  if (fieldsLeft(s, s.turn) <= 0) return refuse('You have planted all your fields');
  s.owner[plot] = s.turn + 1;
  finish(s, -1, plot);
}

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const top = Math.max(...s.scores);
  let winners = s.scores.flatMap((v, i) => (v === top ? [i] : []));
  const pts = `${top} point${top === 1 ? '' : 's'}`;
  if (winners.length === 1) return { winners, label: `Won with ${pts}` };
  const wet = water(s);
  const most = Math.max(...winners.map((i) => harvest(s, i, wet)));
  winners = winners.filter((i) => harvest(s, i, wet) === most);
  return {
    winners,
    label:
      winners.length > 1
        ? `Tied with ${pts}`
        : `Won the tie at ${pts} with more fields on the river`,
  };
}
