import {
  defineMini,
  type MiniA11y,
  type MiniMove,
  type MiniPaint,
  type MiniPart,
  type MiniPile,
  type MiniSet,
  type MiniShape,
  type MiniSpot,
  type PlayingCard,
} from 'zolvery';
import { onlyBombs } from './choose';
import { climbOf, HAND_SIZE, leader, toBeat, type View } from './rules';
import {
  aName,
  cardsFor,
  count,
  isBomb,
  kindOf,
  nameOf,
  needFor,
  power,
  type Shape,
  shapeOf,
  shapesIn,
  TWO,
} from './shapes';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
// The rules spell it "6es".
const sixes = (t: string) => t.replace('6es', 'sixes');
const named = (s: Shape) => sixes(nameOf(s));
const aNamed = (s: Shape) => sixes(aName(s));
const word = (r: number) => nameOf({ run: false, rank: r, size: 1 });
/** A play in words, with runs spelled out. */
const spoken = (s: Shape) =>
  s.run ? `the run from ${word(s.rank)} to ${word(s.rank + s.size - 1)}` : aNamed(s);
const kind = (s: Shape) => (s.run ? 'run' : ['', 'single', 'pair', 'three', 'four'][s.size]);
const W = 296;
const H = 114;

export default defineMini<View>({
  accent: 'clay',
  scored: true,
  things: {
    single: { icon: 'card', aliases: ['single'] },
    pair: { icon: 'card', aliases: ['two of a kind'] },
    run: { icon: 'card', aliases: ['straight', 'sequence'] },
    three: {
      icon: 'attack',
      aliases: ['three of a kind', 'trips', 'bomb'],
      about: ['beats any single, pair, or run'],
    },
    four: {
      icon: 'attack',
      aliases: ['four of a kind', 'quads', 'bomb'],
      about: ['beats even three of a kind'],
    },
    two: { about: ['2s are the highest cards'] },
  },
  view(v, { me, myTurn, result, watching }) {
    const seats = v.scores.length;
    const live = myTurn && !result && !watching;
    const many = v.rounds > 1;
    const order = Array.from({ length: seats }, (_, k) => (me + 1 + k) % seats);
    const others = watching ? order : order.filter((s) => s !== me);
    const handNo = many ? `Hand ${v.hand + 1} of ${v.rounds}. ` : '';

    if (v.scored) {
      const { winner, points, hands } = v.scored;
      const out = shapeOf(v.turns[v.turns.length - 1].cards)!;
      const piles: MiniPile[] = order
        .filter((s) => hands[s].length)
        .map((s) => ({
          seat: s,
          cards: hands[s],
          value: hands[s].length,
          label: hands[s].length === 1 ? 'card' : 'cards',
          a11y: `{${s}} held ${plural(hands[s].length, 'card')}`,
        }));
      const parts: MiniPart[] = [{ a11y: 'Cards held at the end', table: { piles, look: 'rows' } }];
      const moves: MiniMove[] = [];
      if (live) {
        parts.push({
          choices: { items: [{ id: 'next', label: `Deal hand ${v.hand + 2}`, main: true }] },
        });
        moves.push({
          to: 'choices:next',
          move: ['next'],
          a11y: {
            label: `Deal hand ${v.hand + 2}`,
            icon: 'draw',
            about: [
              `{${leader(v.hand + 1, seats)}} {${leader(v.hand + 1, seats)}:lead|leads} next`,
            ],
          },
        });
      }
      const news = `{${winner}} scored ${plural(points, 'point')}`;
      return {
        prompt: result && many ? `Final scores after ${v.rounds} hands` : news,
        a11y: `${handNo}{${winner}} went out with ${spoken(out)} and scored ${plural(points, 'point')}.`,
        parts,
        moves,
      };
    }

    const climb = climbOf(v.turns, seats);
    const top = climb.plays[climb.plays.length - 1];
    const under = climb.over ? undefined : climb.plays[climb.plays.length - 2];
    const topShape = top ? shapeOf(top.cards) : null;
    const facing = toBeat(climb);
    const on = facing ? shapeOf(facing.cards) : null;
    const held = count(v.cards);
    const options = live ? shapesIn(held, on) : [];
    const stuck = live && !options.length;

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });
    const acts = !watching && !result;
    const right = acts ? 196 : W;

    // Opponents and the cards they hold.
    const each = W / others.length;
    others.forEach((s, k) => {
      const passed = !climb.over && climb.passed.includes(s);
      const cx = each * (k + 0.5);
      const tag = passed
        ? `${v.left[s]}, passed`
        : each < 80
          ? String(v.left[s])
          : plural(v.left[s], 'card');
      const size = each < 110 ? 12 : 13;
      const wide = tag.length * size * 0.5;
      const x0 = cx - (wide + 18) / 2;
      shapes.push({ piece: { seat: s }, at: [x0 + 7, 11], size: 18 });
      text(tag, x0 + 18 + wide / 2, 11, size, passed ? 'muted' : 'ink');
      spots.push({
        id: `s${s}`,
        r: [each * k, 0, each, 22],
        label: 'Player',
        a11y: {
          label: `{${s}} {${s}:have|has} ${plural(v.left[s], 'card')} left`,
          about: [passed && 'passed'],
        },
      });
    });

    shapes.push({ rect: [0, 26, right, H - 26, 12], fill: 'soft' });
    const mid = 26 + (H - 26) / 2;
    if (top && topShape) {
      const n = top.cards.length;
      const ch = 64;
      const cw = 46;
      const room = right - 50;
      const adv = n > 1 ? Math.min(cw + 4, (room - cw) / (n - 1)) : 0;
      const total = cw + adv * (n - 1);
      const x0 = (right - total) / 2 + 12;
      const y0 = mid - ch / 2 - 1;
      shapes.push({ piece: { seat: top.seat }, at: [x0 - 18, mid], size: 26 });
      top.cards.forEach((c, k) => {
        shapes.push({
          card: climb.over ? { card: c, tone: 'quiet' } : c,
          r: [Math.round((x0 + k * adv) * 10) / 10, y0, cw, ch],
        });
      });
      spots.push({
        id: 'top',
        r: [Math.round(x0 * 10) / 10, y0, Math.round(total * 10) / 10, ch],
        label: climb.over ? 'Last play' : 'Play to beat',
        a11y: {
          label: `{${top.seat}'s} ${named(topShape)}`,
          thing: kind(topShape),
          about: [
            under && `beat {${under.seat}'s} ${named(shapeOf(under.cards)!)}`,
            climb.over && 'nobody beat it',
          ],
        },
      });
    } else {
      text(many ? `Hand ${v.hand + 1} of ${v.rounds}` : 'One hand', right / 2, mid - 10, 16);
      text('3 is low, 2 is high', right / 2, mid + 13, 13, 'muted');
    }

    if (acts) {
      const button = (id: string, name: string, y: number, h: number, main: boolean) => {
        const x = right + 8;
        const w = W - x - 1;
        shapes.push({
          rect: [x, y, w, h, 10],
          fill: main ? 'ink' : live ? 'paper' : 'soft',
          line: live ? 'ink' : 'faint',
          width: 2,
        });
        text(name, x + w / 2, y + h / 2, 16, main ? 'paper' : live ? 'ink' : 'faint');
        spots.push({ id, r: [x, y, w, h], label: name, a11y: name });
      };
      if (stuck) button('pass', 'Pass', mid - 22, 44, true);
      else if (on) {
        button('play', 'Play', 26, 40, false);
        button('pass', 'Pass', H - 41, 40, false);
      } else button('play', 'Play', mid - 22, 44, false);
    }

    const parts: MiniPart[] = [
      {
        a11y: climb.over ? 'Last play' : 'Play to beat',
        scene: { width: W, height: H, accent: 'clay', shapes, spots },
      },
    ];
    const face = (c: PlayingCard) => ({
      card: c,
      a11y: { value: power(c) + 1, thing: power(c) === TWO ? 'two' : undefined },
    });
    if (!watching)
      parts.push({ a11y: 'Your hand', hand: { cards: v.cards.map(face), most: HAND_SIZE } });

    const moves: MiniMove[] = [];
    if (live) {
      const at = (i: number) => `hand:${i}`;
      const alike: string[][] = [];
      held.forEach((k, r) => {
        if (k > 1) alike.push(v.cards.flatMap((c, i) => (power(c) === r ? [at(i)] : [])));
      });
      const prize = v.left.reduce((n, k, s) => (s === me ? n : n + k), 0);
      const words = (s: Shape): MiniA11y => {
        const rest = v.cards.length - s.size;
        const breaks = !s.run && held[s.rank] > s.size;
        return {
          label: `${on ? 'Play' : 'Lead'} ${spoken(s)}`,
          thing: kind(s),
          value: s.rank + 1 + (isBomb(s) ? 13 * (s.size - 2) : 0),
          about: [
            s.run && `run of ${s.size}`,
            rest
              ? `leaves you ${plural(rest, 'card')}`
              : many
                ? `goes out and scores ${plural(prize, 'point')}`
                : 'goes out and wins',
            breaks && `splits your ${named({ run: false, rank: s.rank, size: held[s.rank] })}`,
            !s.run && s.rank === TWO && '2s are the highest cards',
          ],
        };
      };
      if (options.length) {
        const sets: MiniSet[] = options.map((s) => {
          const cards = cardsFor(v.cards, s);
          return {
            set: cards.map((c) => at(v.cards.indexOf(c))),
            move: ['play', cards],
            a11y: words(s),
          };
        });
        moves.push({
          pick: {
            sets,
            alike,
            submit: 'scene:play',
            a11y: { label: on ? 'Beat the last play' : 'Lead cards', icon: 'card' },
          },
        });
      }
      if (on && facing) {
        const ends = climb.passed.length === seats - 2;
        const a11y: MiniA11y = {
          label: 'Pass',
          icon: 'pass',
          about: [
            ends ? `lets {${facing.seat}} lead anything` : 'you can still play on your next turn',
          ],
        };
        // The full game passes for the player when nothing beats the play.
        moves.push(
          stuck
            ? { auto: ['pass'], to: 'scene:pass', a11y }
            : { to: 'scene:pass', move: ['pass'], a11y },
        );
      }
    }

    let prompt = '';
    const need = on ? needFor(on) : '';
    const passed = climb.passed.map((s) => `{${s}}`).join(' and ');
    if (result) prompt = '';
    else if (!live) {
      if (top && topShape)
        prompt = climb.over
          ? `Nobody beat {${top.seat}'s} ${named(topShape)}`
          : passed
            ? `${passed} passed`
            : `{${top.seat}} played ${aNamed(topShape)}`;
    } else if (stuck) prompt = 'Nothing in your hand beats that';
    else if (!on) prompt = climb.over ? 'Everyone passed. Lead anything' : 'Choose cards to lead';
    else if (onlyBombs(options, on)) prompt = `Only ${kindOf(options[0]).toLowerCase()} beats that`;
    else prompt = `${cap(need)} or pass`;

    const news =
      top && topShape
        ? climb.over
          ? `Nobody beat {${top.seat}'s} ${named(topShape)}, so {${top.seat}} {${top.seat}:lead|leads}.`
          : `{${top.seat}} played ${spoken(topShape)}.${passed ? ` ${passed} passed.` : ''}`
        : `{${v.turn}} {${v.turn}:lead|leads} first.`;
    return {
      prompt,
      a11y: {
        label: `${handNo}${news}`,
        about: [
          ...others.map((s) => `{${s}} {${s}:have|has} ${plural(v.left[s], 'card')}`),
          '3 is low and 2 is high',
        ],
      },
      parts,
      moves,
    };
  },
});
