import {
  defineMini,
  MINI_INPUT,
  type MiniA11y,
  type MiniMove,
  type MiniPaint,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
} from 'zolvery';
import {
  BONUS,
  BONUS_AT,
  bonus,
  CATEGORIES,
  type Category,
  count,
  DICE,
  FIVE_KIND,
  filled,
  ROLLS,
  type Sheet,
  scores,
  total,
  UPPER,
  upper,
} from './sheet';

interface State {
  sheets: Sheet[];
  turn: number;
  dice: number[];
  kept: boolean[];
  rolls: number;
  last: { seat: number; category: number; points: number; dice: number[] } | null;
}

const SLOTS = [0, 1, 2, 3, 4];
const SHORT = [
  'Ones',
  'Twos',
  'Threes',
  'Fours',
  'Fives',
  'Sixes',
  'One pair',
  'Two pairs',
  '3 of a kind',
  '4 of a kind',
  'Sm. straight',
  'Lg. straight',
  'Full house',
  'Chance',
  '5 of a kind',
];
const ALIASES: Partial<Record<Category, string[]>> = {
  pair: ['pair', '1 pair'],
  twoPairs: ['2 pairs'],
  threeKind: ['3 of a kind', 'trips'],
  fourKind: ['4 of a kind', 'quads'],
  smallStraight: ['low straight', 'short straight', '1 to 5'],
  largeStraight: ['high straight', 'long straight', '2 to 6'],
  fullHouse: ['house', 'full boat'],
  fiveKind: ['5 of a kind', 'yacht'],
};
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const named = (c: number) => CATEGORIES[c].name.toLowerCase();

type Look = 'main' | 'open' | 'zero' | 'done' | 'fresh' | 'end';
const LOOKS: Record<Look, { fill: MiniPaint; line?: MiniPaint; width?: number; ink: MiniPaint }> = {
  main: { fill: 'ink', ink: 'paper' },
  open: { fill: 'paper', line: 'ink', width: 2, ink: 'ink' },
  zero: { fill: 'paper', line: 'faint', width: 1.5, ink: 'muted' },
  done: { fill: 'soft', ink: 'muted' },
  end: { fill: 'soft', ink: 'ink' },
  fresh: { fill: 'tint', ink: 'ink' },
};

const W = 76;
const H = 42;

/** The whole sheet, four boxes to a row, so every box keeps its place. */
function sheetPart(a11y: string | MiniA11y) {
  const shapes: MiniShape[] = [];
  const spots: MiniSpot[] = [];
  const box = (i: number, id: string, name: string, value: string, look: Look, said: MiniA11y) => {
    const x = (i % 4) * W;
    const y = Math.floor(i / 4) * H;
    const l = LOOKS[look];
    shapes.push({
      rect: [x + 2, y + 2, W - 4, H - 4, 8],
      fill: l.fill,
      ...(l.line ? { line: l.line, width: l.width } : {}),
    });
    shapes.push({
      text: name,
      at: [x + W / 2, y + 13],
      size: name.length > 11 ? 10 : 11,
      fill: l.ink,
    });
    shapes.push({ text: value, at: [x + W / 2, y + 29], size: 15, fill: l.ink });
    spots.push({ id, r: [x, y, W, H], label: `${name} ${value}`, a11y: said });
  };
  const part = (): MiniPart => ({
    id: 'sheet',
    a11y,
    scene: { width: W * 4, height: H * 4, shapes, spots },
  });
  return { box, part };
}

export default defineMini<State>({
  order: 14,
  scored: true,
  accent: 'sky',
  things: {
    roll: { aliases: ['reroll', 'keep'] },
    ...Object.fromEntries(
      CATEGORIES.filter((c) => c.id !== 'chance').map((c, i) => [
        c.id,
        { aliases: ALIASES[c.id] ?? [`${i + 1}s`, `${i + 1}'s`] },
      ]),
    ),
  },
  view(s, { me, myTurn, result, seats, watching }) {
    const solo = seats === 1;
    const { dice, rolls, last } = s;
    const who = watching ? (result?.winners[0] ?? s.turn) : me;
    const sheet = s.sheets[who];
    const bar = solo ? { score: total(sheet) } : {};
    const have = upper(sheet);
    const most = sheet.slice(0, UPPER).reduce<number>((a, v, c) => a + (v ?? (c + 1) * DICE), 0);
    const earned = bonus(sheet) > 0;
    const lost = most < BONUS_AT;
    const bonusSaid = earned
      ? `${BONUS} point bonus earned`
      : lost
        ? 'bonus out of reach'
        : `${have} of ${BONUS_AT} toward the ${BONUS} point bonus`;
    const filledBox = (c: number, add: ReturnType<typeof sheetPart>['box'], i: number) => {
      const v = sheet[c] ?? 0;
      const fresh = !result && last?.seat === who && last.category === c;
      add(i, CATEGORIES[c].id, SHORT[c], String(v), result ? 'end' : fresh ? 'fresh' : 'done', {
        label: `${CATEGORIES[c].name}, filled with ${pts(v)}`,
        value: v,
      });
    };

    if (result) {
      const sum = total(sheet);
      const lower = sum - have - bonus(sheet);
      const end = sheetPart(`{${who}'s} final sheet`);
      CATEGORIES.forEach((_, c) => {
        filledBox(c, end.box, c);
      });
      end.box(15, 'bonus', 'Bonus', String(bonus(sheet)), 'end', {
        label: `Bonus, ${pts(bonus(sheet))}`,
      });
      return {
        ...bar,
        prompt: solo ? '' : `{${who}'s} sheet`,
        a11y: {
          label: `{${who}} finished with ${pts(sum)}`,
          about: [
            `${have} in ones to sixes`,
            `${bonus(sheet)} bonus`,
            `${lower} in the lower boxes`,
          ],
        },
        parts: [
          {
            a11y: 'Totals',
            stats: [
              { label: 'Upper', value: have, a11y: `Ones to sixes: ${pts(have)}` },
              { label: 'Lower', value: lower, a11y: `Lower boxes: ${pts(lower)}` },
            ],
          },
          end.part(),
        ],
      };
    }

    const round = Math.min(filled(s.sheets[s.turn]) + 1, CATEGORIES.length);
    const news = last
      ? `${solo ? 'Scored' : `{${last.seat}} scored`} ${last.points} in ${CATEGORIES[last.category].short}`
      : '';
    const heard = last
      ? `{${last.seat}} scored ${pts(last.points)} in ${named(last.category)}`
      : '';
    const live = dice.length > 0;
    const left = ROLLS - rolls;
    const kept = SLOTS.filter((i) => s.kept[i]);
    const offer = live ? scores(dice) : [];
    const open = CATEGORIES.flatMap((_, c) => (sheet[c] === null ? [c] : []));
    const ghost = !live && last && !solo ? last.dice : [];

    const moves: MiniMove[] = [];
    if (myTurn && !live)
      moves.push({ auto: ['roll', []], to: 'sheet:roll', a11y: 'Roll the dice' });
    if (myTurn && live) {
      if (left) {
        const n = count(dice);
        const alike = [1, 2, 3, 4, 5, 6]
          .filter((f) => n[f] > 0)
          .map((f) => SLOTS.filter((i) => dice[i] === f));
        let sets: number[][] = [[]];
        for (const g of alike)
          sets = sets.flatMap((set) =>
            Array.from({ length: g.length + 1 }, (_, k) => [...set, ...g.slice(0, k)]),
          );
        moves.push({
          pick: {
            from: SLOTS,
            submit: 'sheet:roll',
            move: ['roll', MINI_INPUT],
            alike: alike.filter((g) => g.length > 1),
            start: kept,
            a11y: { label: 'Keep these dice and roll the rest', thing: 'roll' },
            sets: sets
              .filter((set) => set.length < DICE)
              .map((set) => ({
                set,
                a11y: {
                  label: set.length
                    ? `Keep ${set.map((i) => dice[i]).join(', ')} and reroll ${DICE - set.length}`
                    : 'Reroll all five dice',
                  thing: 'roll',
                  about: [left === 1 ? 'your last roll' : `${left} rolls left`],
                },
              })),
          },
        });
      }
      for (const c of open) {
        const v = offer[c];
        moves.push({
          to: `sheet:${CATEGORIES[c].id}`,
          move: ['score', CATEGORIES[c].id],
          a11y: {
            label: `Score ${v} in ${named(c)}`,
            thing: CATEGORIES[c].id === 'chance' ? undefined : CATEGORIES[c].id,
            value: v,
            about: [
              !v && 'crosses this box off for zero',
              v > 0 &&
                c < UPPER &&
                !earned &&
                !lost &&
                (have + v >= BONUS_AT
                  ? `earns the ${BONUS} point bonus`
                  : `brings the bonus count to ${have + v} of ${BONUS_AT}`),
              open.length === 1 && 'fills your last box',
            ],
          },
        });
      }
    }

    const { box, part } = sheetPart({ label: `{${who}'s} score sheet`, about: [bonusSaid] });
    box(
      0,
      'roll',
      left ? 'Roll' : 'No rolls',
      left ? `${left} left` : '–',
      left && myTurn ? 'main' : 'done',
      {
        label: left ? `Roll, ${left} ${left === 1 ? 'roll' : 'rolls'} left` : 'No rolls left',
      },
    );
    CATEGORIES.forEach((c, i) => {
      if (sheet[i] !== null) filledBox(i, box, i + 1);
      else if (live) {
        const v = offer[i];
        box(i + 1, c.id, SHORT[i], String(v), myTurn && v ? 'open' : 'zero', {
          label: `${c.name}, ${pts(v)}`,
          value: v,
        });
      } else box(i + 1, c.id, SHORT[i], '–', 'zero', { label: `${c.name}, empty` });
    });

    const chase = !earned && !lost && have > 0 ? ` · Bonus ${have}/${BONUS_AT}` : '';
    return {
      ...bar,
      prompt: !myTurn
        ? live
          ? `{${s.turn}} {${s.turn}:are|is} on roll ${rolls}`
          : news
        : !live
          ? news || 'Roll the dice'
          : offer[FIVE_KIND] && sheet[FIVE_KIND] === null
            ? 'Five of a kind!'
            : !left
              ? `Pick a box to score${chase}`
              : rolls === 1 && last && last.seat !== me
                ? news
                : `Keep dice or pick a box${chase}`,
      a11y: {
        label: live
          ? `Round ${round} of ${CATEGORIES.length}, roll ${rolls} of ${ROLLS}. Dice: ${dice.join(', ')}`
          : `Round ${round} of ${CATEGORIES.length}`,
        about: [heard, bonusSaid, solo && `total ${pts(total(sheet))}`],
      },
      parts: [
        {
          a11y: live ? `{${s.turn}'s} dice` : ghost.length ? 'Dice from the last turn' : 'Dice',
          dice: {
            dice: live ? dice : ghost,
            most: DICE,
            kept: !myTurn && rolls > 1 ? kept : undefined,
            dim: live ? undefined : ghost.map((_, i) => i),
          },
        },
        part(),
      ],
      moves,
    };
  },
});
