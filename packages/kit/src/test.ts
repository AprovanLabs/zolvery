// A harness for testing a game's rules without a browser.
import type { Game, Group, Json, MoveOf, Sample, Seat, Settings, Strength } from './api';
import type { Mini, MiniRoom } from './mini';
import { VERSUS } from './realtime/link';
import { REPLAY, replayBots, replayTape } from './realtime/tape';
import { type GroupChoice, regroupMove } from './runtime/group';
import { type MiniShown, runMini } from './runtime/mini/check';
import { type BoardEntry, CARRY_ON, type Manifest, type Match } from './runtime/protocol';
import { attachedData, directRules, type Rules } from './runtime/rules';
import { deriveSeed } from './runtime/seed';
import { checkSummary, summaryInput } from './runtime/summary';
import { runWidget, type WidgetShown } from './runtime/widget';
import type { Summarizer, Summary } from './summary';
import type { Widget } from './widget';

export interface TestOptions {
  /** Number of seats, or a strength per seat with null for a person. */
  seats?: number | (Strength | null)[];
  settings?: Settings;
  /** Who plays a game with a `group`, such as `{ players: 5 }`. */
  group?: GroupChoice;
  /** Any text. The same text gives the same game. */
  seed?: string;
  day?: string;
  content?: Json;
  /** False starts an ordinary or practice match. */
  daily?: boolean;
  /** Any text, for another player of the same daily match. */
  player?: string;
  /** Entries to deal into the match. Examples fill the rest. */
  dealt?: Sample[];
  /** Starts the match as one opened from a shared entry. */
  challenge?: boolean;
  /** Starts the match as one whose player already entered this period. */
  entered?: boolean;
}

type StateOf<G> = G extends Game<infer S, any, any, any> ? S : never;
type MovesOf<G> = G extends Game<any, infer M, any, any> ? M : never;
type ViewOf<G> = G extends Game<any, any, infer V, any> ? V : never;

export interface TestMatch<G extends Game> {
  readonly manifest: Manifest;
  readonly match: Match;
  readonly state: StateOf<G>;
  readonly turn: Seat[];
  readonly result: Match['result'];
  /** Plays a move, by default for the first seat whose turn it is. Throws if refused. */
  move(move: MoveOf<MovesOf<G>>, seat?: Seat): Promise<void>;
  /** Returns why a move was refused. Throws if it was accepted. */
  refused(move: MoveOf<MovesOf<G>> | [string, any?], seat?: Seat): Promise<string>;
  /**
   * Carries on without the seats whose turn it is, as a waiting player may at
   * an online table. Defaults to the first waiting seat. Throws if refused.
   */
  carryOn(seat?: Seat): Promise<void>;
  /** The group playing, in a game with a `group`. */
  readonly group: Group;
  /** Changes the group or settings during the match. Throws if refused. */
  regroup(group?: GroupChoice, settings?: Settings): Promise<void>;
  view(seat: Seat | null): Promise<ViewOf<G>>;
  /** What a summary says of this match, checked as the server checks it. */
  summary(of: Summarizer<ViewOf<G>>): Promise<Summary | null>;
  /** What a widget shows `seat`, checked as the server checks it. */
  widget(of: Widget<ViewOf<G>>, summary: Summarizer<ViewOf<G>>, seat?: Seat): Promise<WidgetShown>;
  /** What a mini view shows `seat`, checked as the server checks it. */
  mini(
    of: Mini<ViewOf<G>>,
    o?: { seat?: Seat; room?: MiniRoom; summary?: Summarizer<ViewOf<G>>; watching?: boolean },
  ): Promise<MiniShown>;
  bot(seat?: Seat, strength?: Strength): Promise<MoveOf<MovesOf<G>> | null>;
  /**
   * Lets bots, or `realtime.sample`, play until the game ends. In a real-time
   * game for several seats, seats given a strength keep it.
   */
  autoplay(strength?: Strength, maxMoves?: number): Promise<void>;
  entries(): Promise<BoardEntry[]>;
  /**
   * Advances a real-time game. With several seats, each entry holds one input
   * per seat, and an input lasts until another replaces it in the same call.
   */
  advance(inputs: Json[][]): Promise<void>;
}

/** Every data file of the game under test, by key. */
export function gameData<T = any>(game?: Game): Record<string, T> {
  const files = attachedData(game);
  const out: Record<string, T> = {};
  for (const key of Object.keys(files).sort()) out[key] = JSON.parse(files[key]);
  return out;
}

export async function play<G extends Game>(
  game: G | Rules,
  options: TestOptions = {},
): Promise<TestMatch<G>> {
  const rules =
    'call' in game && typeof game.call === 'function' ? (game as Rules) : directRules(game as G);
  const manifest = await rules.call('describe', {});
  const seats = options.seats ?? manifest.seats.min;
  const list = typeof seats === 'number' ? Array<null>(seats).fill(null) : seats;
  let match = await rules.call('start', {
    seed: await deriveSeed('zolvery-test', options.seed ?? 'test'),
    day: options.day ?? '2026-01-01',
    seats: list.map((bot, i) => ({ name: `P${i + 1}`, bot })),
    settings: options.settings,
    group: options.group,
    content: options.content,
    daily: options.daily,
    ...(options.player === undefined
      ? {}
      : { personal: await deriveSeed('zolvery-test', options.seed ?? 'test', options.player) }),
    dealt: options.dealt,
    challenge: options.challenge,
    entered: options.entered,
  });
  const step = (move: any, seat = match.turn[0] ?? 0) =>
    rules.call('move', { match, seat, move }).then((r) => {
      if (r.ok) match = r.match;
      return r;
    });
  const bot = (seat = match.turn[0] ?? 0, strength?: Strength) =>
    rules.call('bot', { match, seat, strength });

  return {
    manifest,
    get match() {
      return match;
    },
    get state() {
      return match.state as StateOf<G>;
    },
    get turn() {
      return match.turn;
    },
    get result() {
      return match.result;
    },
    async move(move, seat) {
      const r = await step(move, seat);
      if (!r.ok) throw new Error(`Move refused: ${r.reason}`);
    },
    get group() {
      return match.group!;
    },
    async regroup(group, settings) {
      const r = await step(regroupMove({ group, settings }));
      if (!r.ok) throw new Error(`Change refused: ${r.reason}`);
    },
    async refused(move, seat) {
      const r = await step(move, seat);
      if (r.ok) throw new Error(`Move ${JSON.stringify(move)} was accepted`);
      return r.reason;
    },
    async carryOn(seat = match.seats.findIndex((_, i) => !match.turn.includes(i))) {
      if (!manifest.carryOn) throw new Error('This game has no carryOn');
      if (seat < 0) throw new Error('No seat is waiting');
      const r = await step([CARRY_ON], seat);
      if (!r.ok) throw new Error(`Carrying on refused: ${r.reason}`);
    },
    view: (seat) => rules.call('view', { match, seat }) as Promise<ViewOf<G>>,
    async summary(of) {
      const { view, ctx } = summaryInput(match, await rules.call('view', { match, seat: null }));
      return checkSummary(
        JSON.parse(JSON.stringify(of(view as ViewOf<G>, ctx) ?? null)),
        ctx.seats,
      );
    },
    async widget(of, summary, seat = match.turn[0] ?? 0) {
      return runWidget(summary, of, match, await rules.call('view', { match, seat }), seat);
    },
    async mini(of, { seat = match.turn[0] ?? 0, ...o } = {}) {
      const view = await rules.call('view', { match, seat: o.watching ? null : seat });
      return runMini(of, match, view, seat, o);
    },
    bot: bot as TestMatch<G>['bot'],
    async autoplay(strength = 'medium', maxMoves = 1000) {
      if (manifest.realtime && match.seats.length > 1) {
        const bots = match.seats.map((s) => s.bot ?? strength);
        match = await replayBots(rules, match, manifest.realtime.maxSteps, bots, VERSUS.chunk);
      }
      while (manifest.realtime && !match.result) {
        const tape = await rules.call('sample', { match, steps: REPLAY.chunk });
        match = await replayTape(rules, match, tape);
      }
      for (let i = 0; i < maxMoves && !match.result; i++) {
        let moved = false;
        for (const seat of match.turn) {
          const move = await bot(seat, strength);
          if (!move) continue;
          const r = await step(move, seat);
          if (!r.ok) throw new Error(`Bot move refused: ${r.reason}`);
          moved = true;
          break;
        }
        if (!moved) throw new Error('No bot had a move');
      }
      if (!match.result) throw new Error(`The game did not end in ${maxMoves} moves`);
    },
    entries: () => rules.call('entries', { match }),
    async advance(inputs) {
      match = await rules.call('advance', { match, inputs });
    },
  };
}
