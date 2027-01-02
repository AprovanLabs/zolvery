// The view of a race and the words for its moves.
import type { Move } from '../api';
import { BINARY, type Faces, type Race, sumDice } from '../play/dice';
import { type MiniEntity, type MiniOfferAction, type MiniProps, miniOffer } from './offer';
import type { MiniA11y, MiniContext, MiniMove, MiniPart, MiniTarget, MiniView } from './types';

/** One move of a race, as `miniRace()` compares it with the others. */
export interface MiniRaceMove {
  /** How far along its path the moving piece is. Higher is further ahead. */
  step?: number;
  /** True when it brings a waiting piece onto the board. */
  enters?: boolean;
  /** The count it plays, where dice are played one by one. */
  by?: number;
  /** The two dice it spends together. */
  both?: readonly number[];
  /** True when it captures. */
  hits?: boolean;
}

export type RaceTap = MiniRaceMove & {
  to: MiniTarget;
  move: Move;
  from?: MiniTarget;
  ends?: [from: MiniTarget, to: MiniTarget];
  a11y?: string | MiniA11y;
};

/** What a helper built on `miniRace()` knows about a move beyond `MiniRaceMove`. */
export interface RaceMore {
  has?: MiniProps;
  effects?: MiniOfferAction['effects'];
  /** The places it leaves and reaches. */
  from?: MiniEntity;
  to?: MiniEntity;
}

/** Words for the moves of a race, in order. */
export function raceWords(
  ctx: Pick<MiniContext, 'voice'>,
  moves: readonly (MiniRaceMove & { a11y?: string | MiniA11y; more?: RaceMore })[],
  { one = 'piece', face = String }: { one?: string; face?(by: number): string } = {},
): MiniA11y[] {
  const things: Record<string, MiniEntity> = {
    path: { name: 'the path', space: { path: Math.max(0, ...moves.map((m) => m.step ?? 0)) } },
  };
  const given = moves.map((m) => (typeof m.a11y === 'string' ? { label: m.a11y } : (m.a11y ?? {})));
  const actions = moves.map((m, i): MiniOfferAction => {
    const a = given[i];
    const more = m.more ?? {};
    const on = m.enters ? 'new' : m.step === undefined ? `m${i}` : `p${m.step}`;
    things[on] ??= {
      name: one,
      kind: one,
      of: 'me',
      ...(!m.enters && m.step !== undefined ? { in: 'path', at: m.step } : {}),
    };
    if (more.from) things[`f${i}`] = more.from;
    if (more.to) things[`t${i}`] = more.to;
    const named = m.by === undefined ? '' : face(m.by);
    const effects = more.effects ?? [
      m.hits &&
        !a.thing &&
        ({ is: 'take', what: 'pieces', n: 1, say: 'captures a piece' } as const),
    ];
    return {
      do: m.enters ? 'enter' : 'move',
      say: a.label || 'Move',
      on,
      from: more.from && `f${i}`,
      to: more.to && `t${i}`,
      has: !ctx.voice
        ? more.has
        : {
            ...(m.by === undefined
              ? {}
              : m.enters
                ? { count: `uses the ${named}` }
                : {
                    distance: {
                      n: m.by,
                      say: [
                        named === String(m.by) ? `moves ${m.by} forward` : `uses ${named}`,
                        ...(m.both ? [`both dice, the total of ${m.both.join(' and ')}`] : []),
                      ].join(', '),
                    },
                  }),
            ...more.has,
          },
      effects,
      note: a.about,
    };
  });
  return miniOffer(ctx, { things, actions }).map((w, i) => {
    const { about: _, ...a } = given[i];
    return {
      icon: moves[i].hits ? 'attack' : 'move',
      ...a,
      ...(w.about ? { about: w.about } : {}),
    };
  });
}

/**
 * The dice, prompt, and moves of a race run by `raceTurns`. Each entry of
 * `moves` is where to tap and the move it makes. Throwing is
 * played for the player.
 */
export function miniRace(
  race: Race,
  ctx: Pick<MiniContext, 'me' | 'myTurn' | 'result' | 'voice'>,
  o: {
    faces?: Faces;
    most?: number;
    /**
     * `step` is how far along its path the moving piece is, so the leading
     * and rearmost can be told apart. `hits` marks a move that captures and
     * `enters` one that brings a waiting piece onto the board. `by` is the
     * count a move plays where dice are played one by one, and `both` the dice
     * it spends together. Voice control reads `ends`, where the piece starts
     * and stops on the board, in place of `to`.
     */
    moves: RaceTap[];
    /** What a piece is called and how a count reads. */
    names?: { one?: string; face?(by: number): string };
    total?: (dice: readonly number[]) => number;
    /** The move that throws. Defaults to `['roll']`. Null leaves throwing out. */
    roll?: Move | null;
    /** Said before the prompt, such as "Another throw." */
    lead?: string;
    /** The lead in fewer words, for a watch. */
    brief?: string;
  },
): MiniView & { parts: MiniPart[]; moves: MiniMove[] } {
  return raceView(race, ctx, o);
}

/** `miniRace()` for helpers that know more about each move. */
export function raceView(
  race: Race,
  ctx: Parameters<typeof miniRace>[1],
  o: Omit<Parameters<typeof miniRace>[2], 'moves'> & { moves: (RaceTap & { more?: RaceMore })[] },
): ReturnType<typeof miniRace> {
  const count = o.total ?? sumDice;
  const n = count(race.dice);
  const live = race.dice.length > 0;
  const moves: MiniMove[] = [];
  let prompt = '';
  if (ctx.myTurn && !ctx.result) {
    if (live) {
      const words = raceWords(ctx, o.moves, o.names);
      for (const [i, { step, hits, enters, by, both, ends, more, ...m }] of o.moves.entries()) {
        const path =
          ctx.voice && ends && ends[0] !== ends[1] ? { ...m, from: ends[0], to: ends[1] } : m;
        moves.push({ ...path, a11y: words[i] });
      }
      prompt = `${o.lead ? `${o.lead} ` : ''}Move a piece ${n}`;
    } else if (o.roll !== null)
      moves.push({ auto: o.roll ?? ['roll'], label: 'Roll', a11y: { icon: 'roll' } });
  }
  const passed = race.passed.filter((t) => t.seat === ctx.me).pop();
  if (prompt && passed && !o.lead) prompt = `No move for ${count(passed.dice)}. Now move ${n}`;
  const lead = o.brief ?? o.lead;
  const brief = !prompt
    ? undefined
    : lead
      ? `${lead} Move ${n}`
      : passed
        ? `Stuck on ${count(passed.dice)}. Move ${n}`
        : undefined;
  return {
    prompt,
    ...(brief && brief.length <= 40 ? { brief } : {}),
    parts: [
      {
        dice: {
          race: { turn: race.turn, dice: race.dice, thrown: race.thrown, passed: [], throws: 0 },
          faces: o.faces,
          look: o.faces === BINARY ? 'lots' : undefined,
          most: o.most ?? (race.dice.length || race.thrown?.dice.length || 2),
          total: o.total ? count(live ? race.dice : (race.thrown?.dice ?? [])) : true,
        },
      },
    ],
    moves,
  };
}
