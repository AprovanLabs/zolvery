import {
  cardName,
  defineMini,
  type MiniA11y,
  type MiniFace,
  type MiniMove,
  type MiniPaint,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type PlayingCard,
  type Suit,
  suitName,
  suitOf,
} from 'zolvery';
import {
  canPour,
  cost,
  crossed,
  inStride,
  type Kind,
  kindOf,
  LANES,
  LENGTH,
  legal,
  reached,
  type Step,
  take,
  type View,
  value,
} from './rules';

// Outlines of the suits in a box from -10 to 10.
const SUIT_PATHS: Record<Suit, number[]> = {
  H: [0, 9, -9, 0, -10, -4, -8, -8, -4, -9, 0, -5, 4, -9, 8, -8, 10, -4, 9, 0],
  D: [0, -10, 7.5, 0, 0, 10, -7.5, 0],
  S: [
    0, -10, 9, 0, 9.5, 3, 7, 6, 3.5, 6, 1.5, 4.5, 3.5, 10, -3.5, 10, -1.5, 4.5, -3.5, 6, -7, 6,
    -9.5, 3, -9, 0,
  ],
  C: [
    0, -10, 3.5, -8.5, 4.5, -5, 3, -2, 6.5, -3, 9.5, -1, 10, 2.5, 8, 5.5, 4.5, 6, 1.5, 4, 3.5, 10,
    -3.5, 10, -1.5, 4, -4.5, 6, -8, 5.5, -10, 2.5, -9.5, -1, -6.5, -3, -3, -2, -4.5, -5, -3.5, -8.5,
  ],
};
const suit = (s: Suit, x: number, y: number, size: number, fill: MiniPaint): MiniShape => ({
  path: SUIT_PATHS[s].map((n, i) => Math.round(((i % 2 ? y : x) + (n * size) / 20) * 10) / 10),
  closed: true,
  fill,
});

const NAMES: Record<Kind, string> = { dune: 'Dune', well: 'Well', cask: 'Cask' };
const said = (c: PlayingCard) => cardName(c).toLowerCase();
const what = (c: PlayingCard) => `${kindOf(c)} ${value(c)}`;
const face = (card: PlayingCard, more: Partial<MiniFace> = {}): MiniFace => ({
  card,
  a11y: { thing: kindOf(card), value: value(card) },
  ...more,
});

/** What taking `card` would do, in a few words for the table. */
function effect(v: View, card: PlayingCard, pour = false) {
  const kind = kindOf(card);
  const next = take(v, card, pour);
  const change = next.water - v.water;
  if (kind === 'well')
    return {
      mark: `+${change}`,
      word: change ? 'Well' : 'Full',
      facts: [
        change ? `restores ${change} water` : 'restores nothing, water is full',
        change > 0 && change < value(card) && `${value(card) - change} water spills over`,
      ],
    };
  if (kind === 'cask') {
    const kept = next.cask === card;
    return {
      mark: String(value(next.cask!)),
      word: kept ? 'Cask' : 'Keep yours',
      facts: [
        kept
          ? v.cask
            ? `replaces your cask of ${value(v.cask)}`
            : `gives a cask that covers ${value(card)} water`
          : `you keep your cask of ${value(v.cask!)}`,
      ],
    };
  }
  const full = cost(v, card);
  const paid = pour && v.cask ? Math.max(0, full - value(v.cask)) : full;
  const dry = next.water <= 0;
  return {
    mark: paid ? `-${paid}` : '0',
    word: dry ? 'Runs dry' : inStride(v, card) ? 'In stride' : 'Dune',
    facts: [
      paid ? `costs ${paid} water` : 'costs no water',
      inStride(v, card) && 'in stride, only the difference counts',
      pour && `uses up your cask of ${value(v.cask!)}`,
      dry ? 'runs you dry and ends the crossing' : `leaves ${next.water} water`,
    ],
  };
}

export default defineMini<View>({
  accent: 'rose',
  things: {
    dune: { aliases: ['dune', 'sand'] },
    well: { aliases: ['well', 'oasis'] },
    cask: {
      aliases: ['cask', 'barrel', 'keg'],
    },
    stride: { aliases: ['stride', 'in stride'] },
  },
  view(v, { myTurn, result, watching, room }) {
    const live = myTurn && !result && !watching;
    const small = room === 'watch';
    const { water, most, cask, last, lanes } = v;
    const steps = live ? legal(v) : [];
    const after = (m: Step) => take(v, lanes[m.lane][0], !!m.cask).water;
    const doomed = live && steps.every((m) => after(m) <= 0);
    const pourable = steps.some((m) => m.cask);
    const done = reached(v);
    const won = !!result && crossed(v);
    const final = v.trail.length === LENGTH - 1;
    const striding = !!last && kindOf(last) === 'dune';
    const you = watching ? 'the caravan' : 'you';

    const describe = (m: Step): MiniTap => {
      const card = lanes[m.lane][0];
      const kind = kindOf(card);
      const e = effect(v, card, !!m.cask);
      const left = after(m);
      const name = `${said(card)} ${kind}`;
      return {
        to: `lanes:${m.lane}`,
        move: [m.cask ? 'pour' : 'take', m.lane],
        a11y: {
          label: m.cask
            ? `Use your cask on the ${name} in lane ${m.lane + 1}`
            : `Take the ${name} in lane ${m.lane + 1}`,
          icon: m.cask ? 'defend' : kind === 'dune' ? 'move' : 'keep',
          thing: inStride(v, card) ? 'stride' : undefined,
          value: left,
          about: [
            ...e.facts,
            kind !== 'dune' && striding && 'breaks your stride',
            final && left > 0 && 'finishes the crossing',
          ]
            .filter(Boolean)
            .slice(0, 5),
        },
      };
    };

    const caskAt = small ? 'camp:cask' : 'lanes:cask';
    const undoAt = small ? 'camp:undo' : 'lanes:undo';
    const moves: MiniMove[] = [];
    for (const m of steps) {
      if (m.cask) continue;
      const card = lanes[m.lane][0];
      const tap = describe(m);
      if (!doomed && after(m) <= 0) {
        // A step that ends the crossing asks first, as in the full game.
        const ask = 'That runs you dry';
        if (canPour(v, card)) {
          const pour = describe({ lane: m.lane, cask: true });
          const e = effect(v, card, true);
          moves.push({ ...pour, label: `Use cask ${e.mark}`, ask });
          moves.push({ ...tap, label: 'Run dry', ask });
        } else
          moves.push({
            ...tap,
            path: [`lanes:${m.lane}`, `lanes:${m.lane}`],
            ask: small ? 'Dry! Tap again' : 'That runs you dry. Tap again',
          });
      } else moves.push({ ...tap, unmarked: true });
    }
    for (const m of steps)
      if (m.cask && cask)
        moves.push({
          ...describe(m),
          from: caskAt,
          ask: small ? 'Pick a dune' : `Pick a dune. Cask covers ${value(cask)}`,
        });
    if (live && v.undo)
      moves.push({
        to: undoAt,
        move: ['undo'],
        unmarked: true,
        a11y: { label: 'Undo the last step', about: [!!last && `takes back the ${said(last)}`] },
      });

    const laneWords = (i: number): MiniA11y => {
      const [card, next] = lanes[i];
      if (!card) return { label: `Lane ${i + 1}, empty` };
      return {
        label: `Lane ${i + 1}, ${what(card)}, ${said(card)}`,
        thing: kindOf(card),
        about: [
          ...(result || live ? [] : effect(v, card).facts.slice(0, 2)),
          next ? `behind it: ${what(next)}, ${said(next)}` : 'the last card in this lane',
        ],
      };
    };
    const lastWords: MiniA11y = last
      ? {
          label: `Last card, ${what(last)}, ${said(last)}`,
          about: [
            !result &&
              (striding
                ? `another ${suitName(suitOf(last)).slice(0, -1)} dune costs only the difference`
                : 'no stride'),
          ],
        }
      : { label: 'Start of the crossing' };
    const caskWords: MiniA11y = cask
      ? {
          label: `Cask carried, covers ${value(cask)} water`,
          about: ['works once, on a dune'],
        }
      : { label: 'No cask carried' };

    const follows = lanes.some(([c]) => c && inStride(v, c));
    let prompt = '';
    if (result) prompt = won ? 'Your caravan made it across' : 'The water ran out';
    else if (watching) prompt = `${water} water left`;
    else if (doomed) prompt = 'Every way ahead runs you dry';
    else if (last && follows) prompt = `In stride: ${suitName(suitOf(last))} cost the difference`;
    else if (last && last === cask) prompt = 'Tap your cask, then a dune, to use it';
    else if (live) prompt = 'Take the front card of any lane';

    const a11y = {
      label: `${done} of ${LENGTH} cards crossed, with ${water} of ${most} water. ${
        cask ? `Carrying a cask of ${value(cask)}.` : 'No cask carried.'
      }`,
      about: [
        !result &&
          striding &&
          `${you} ${watching ? 'is' : 'are'} in stride on ${suitName(suitOf(last!))}`,
        !result && `${v.left} card${v.left === 1 ? '' : 's'} not yet seen`,
      ],
    };

    if (small) {
      const parts: MiniPart[] = won
        ? [{ a11y: 'Caravan', stats: [{ label: 'Water', value: water, of: most }] }]
        : [
            {
              id: 'lanes',
              a11y: 'Lanes',
              table: {
                look: 'row',
                most: LANES,
                piles: lanes.map(([c], i) => ({
                  id: String(i),
                  card: c
                    ? face(c, { tone: live && take(v, c).water <= 0 ? 'bad' : undefined })
                    : null,
                  label: !c
                    ? '-'
                    : result
                      ? NAMES[kindOf(c)]
                      : kindOf(c) === 'cask'
                        ? 'Cask'
                        : effect(v, c).mark,
                  a11y: laneWords(i),
                })),
              },
            },
          ];
      if (live)
        parts.push({
          id: 'camp',
          a11y: 'Caravan',
          choices: {
            cols: 2,
            most: 2,
            items: [
              { id: 'cask', label: cask ? `Cask ${value(cask)}` : 'No cask', a11y: caskWords },
              { id: 'undo', label: 'Undo' },
            ],
          },
        });
      return {
        prompt: doomed ? `${water} water, stuck` : `${water} water`,
        a11y,
        parts,
        moves,
      };
    }

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });
    const box = (
      r: [number, number, number, number],
      fill: MiniPaint,
      line: MiniPaint | null = 'ink',
      round = 8,
    ) =>
      shapes.push(
        line ? { rect: [...r, round], fill, line, width: 2 } : { rect: [...r, round], fill },
      );
    const ink = (c: PlayingCard): MiniPaint => (kindOf(c) === 'dune' ? 'deep' : 'ink');
    /** A card with its value and suit side by side. */
    const card = (c: PlayingCard, x: number, y: number, w: number, h: number, fill: MiniPaint) => {
      box([x, y, w, h], fill);
      const k = Math.min(h * 0.5, w * 0.4);
      text(String(value(c)), x + w * 0.35, y + h / 2, value(c) > 9 ? k * 0.9 : k, ink(c));
      shapes.push(suit(suitOf(c), x + w * 0.73, y + h / 2, k * 0.72, ink(c)));
    };

    if (won) {
      v.trail.forEach((c, i) => {
        const x = 4 + (i % 8) * 37;
        const y = 6 + Math.floor(i / 8) * 60;
        box([x, y, 33, 52], kindOf(c) === 'dune' ? 'paper' : 'soft', 'ink', 6);
        text(String(value(c)), x + 16.5, y + 16, 18, ink(c));
        shapes.push(suit(suitOf(c), x + 16.5, y + 37, 15, ink(c)));
      });
      return {
        score: `${done}/${LENGTH}`,
        prompt,
        a11y,
        parts: [
          {
            a11y: {
              label: 'The route the caravan took',
              about: [0, 1, 2, 3].map((k) =>
                v.trail
                  .slice(k * 8, k * 8 + 8)
                  .map((c) => `${value(c)}${c[1]}`)
                  .join(' '),
              ),
            },
            scene: { width: 300, height: 250, accent: 'rose', shapes },
          },
        ],
      };
    }

    lanes.forEach(([c, next], i) => {
      const x = 6 + i * 100;
      const cx = x + 44;
      box([x - 4, 2, 96, 160], 'soft', null, 12);
      if (!c) {
        box([x + 6, 46, 76, 62], 'soft', 'faint');
        spots.push({
          id: String(i),
          r: [x, 6, 88, 152],
          label: `Lane ${i + 1}`,
          a11y: laneWords(i),
        });
        return;
      }
      if (next) {
        box([x + 14, 9, 60, 30], 'paper', 'faint', 6);
        text(String(value(next)), cx - 9, 24, 16, ink(next));
        shapes.push(suit(suitOf(next), cx + 11, 24, 13, ink(next)));
      }
      const e = effect(v, c);
      const kind = kindOf(c);
      const dry = !result && take(v, c).water <= 0;
      card(c, x + 6, 46, 76, 62, 'paper');
      if (result) text(NAMES[kind], cx, 134, 16, 'muted');
      else {
        const fill: MiniPaint =
          kind === 'well' && e.mark !== '+0'
            ? 'good'
            : dry
              ? 'bad'
              : inStride(v, c)
                ? 'hold'
                : 'paper';
        box([x + 4, 116, 80, 40], fill, null, 10);
        text(e.mark, cx, 130, 19);
        text(e.word, cx, 147, 12.5);
      }
      spots.push({ id: String(i), r: [x, 6, 88, 152], label: `Lane ${i + 1}`, a11y: laneWords(i) });
    });

    // The caravan: last card, water, cask, undo.
    const Y = 174;
    const CH = 52;
    const under = (t: string, cx: number) => text(t, cx, Y + CH + 13, 13, 'muted');
    if (last) card(last, 6, Y, 64, CH, striding && !result ? 'hold' : 'paper');
    else {
      box([6, Y, 64, CH], 'soft', 'faint');
      shapes.push({ piece: { mark: 'flag', tone: 'light' }, at: [38, Y + CH / 2], size: 40 });
    }
    under(result ? 'Last card' : striding ? 'Stride' : last ? 'No stride' : 'Start', 38);
    spots.push({ id: 'last', r: [6, Y, 64, CH], label: 'Last card', a11y: lastWords });

    box([80, Y, 64, CH], 'soft', null);
    const level = Math.round((52 * Math.min(water, most)) / Math.max(1, most));
    box([86, Y + 38, 52, 8], 'faint', null, 4);
    if (level > 0)
      box([86, Y + 38, Math.max(8, level), 8], water <= 6 && !result ? 'bad' : 0, null, 4);
    text(String(water), 112, Y + 20, 26);
    under('Water', 112);
    spots.push({
      id: 'water',
      r: [80, Y, 64, CH],
      label: 'Water',
      a11y: `Water, ${water} of ${most}`,
    });

    if (cask) card(cask, 154, Y, 64, CH, 'paper');
    else box([154, Y, 64, CH], 'soft', 'faint');
    under(cask ? (pourable ? 'Use cask' : 'Cask') : 'No cask', 186);
    spots.push({ id: 'cask', r: [154, Y, 64, CH], label: 'Cask', a11y: caskWords });

    if (live) {
      box([230, Y + 6, 64, CH - 12], v.undo ? 'paper' : 'soft', v.undo ? 'ink' : 'faint', 10);
      text('Undo', 262, Y + CH / 2, 16, v.undo ? 'ink' : 'faint');
      spots.push({ id: 'undo', r: [230, Y + 6, 64, CH - 12], label: 'Undo', a11y: 'Undo' });
    }

    return {
      score: `${done}/${LENGTH}`,
      prompt,
      a11y,
      parts: [
        {
          id: 'lanes',
          a11y: {
            label: 'Three lanes and the caravan',
            about: [
              'red cards are dunes, spades are wells, clubs are casks',
              'the small card above each lane comes next',
            ],
          },
          scene: { width: 300, height: 250, accent: 'rose', shapes, spots },
        },
      ],
      moves,
    };
  },
});
