import {
  countOf,
  defineMini,
  type MiniColor,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
} from 'zolvery';
import {
  affords,
  extraOf,
  fillable,
  type Goods,
  isFree,
  type News,
  ORDERS,
  over,
  ROUNDS,
  RUNNERS,
  type State,
  scores,
  total,
  turnOf,
  worth,
  yieldOf,
} from './rules';

const W = 296;
const H = 250;
const NAMES = [
  ['apple', 'apples'],
  ['fish', 'fish'],
  ['mushroom', 'mushrooms'],
];
const TONE: MiniColor[] = ['red', 'blue', 'brown'];
const PLACES = ['top left', 'top right', 'bottom left', 'bottom right'];

const say = (g: Goods) =>
  g.flatMap((n, k) => (n ? [countOf(n, NAMES[k][0], NAMES[k][1])] : [])).join(' and ') || 'nothing';
const tell = (e: News) =>
  e.order
    ? `{${e.by}} filled an order for ${countOf(worth(e.order))}`
    : `{${e.by}} took ${say(e.got)}`;
const q = (v: number) => Math.round(v * 10) / 10;
const good = (k: number, x: number, y: number, size: number, dim = false): MiniShape => ({
  piece: { art: NAMES[k][0], tone: dim ? 'light' : TONE[k] },
  at: [q(x), q(y)],
  size,
});

export default defineMini<State>({
  accent: 'stone',
  watch: false,
  art: {
    apple: [
      { d: 'M50 30C50 20 54 12 60 8', stroke: 8 },
      {
        d: 'M50 32C36 20 12 26 12 52C12 76 28 94 40 92C45 91 47 89 50 89C53 89 55 91 60 92C72 94 88 76 88 52C88 26 64 20 50 32Z',
      },
    ],
    fish: [
      { d: 'M6 50C20 22 52 20 70 42L94 24V76L70 58C52 80 20 78 6 50Z' },
      { circle: [28, 46, 6], paint: 'detail' },
    ],
    mushroom: [
      { rect: [36, 50, 28, 42, 8] },
      { d: 'M8 58C8 26 28 10 50 10C72 10 92 26 92 58Z' },
      { circle: [36, 38, 7], paint: 'detail' },
      { circle: [62, 32, 6], paint: 'detail' },
    ],
  },
  things: {
    fill: { icon: 'score', aliases: ['buy'] },
    keep: { icon: 'keep' },
    visit: { icon: 'move', aliases: ['visit', 'go to'] },
  },
  view(s, { me, myTurn, result, watching }) {
    const n = s.players.length;
    const ended = over(s) || !!result;
    const live = myTurn && !ended && !watching;
    const who = watching ? turnOf(s) : me;
    const bag = s.players[who].bag;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [q(x), q(y)], size, fill });
    /** Goods in a row centered on x. */
    const pile = (
      g: Goods,
      x: number,
      y: number,
      step: number,
      o: { have?: Goods; extra?: number } = {},
    ) => {
      let i = 0;
      const x0 = x - ((total(g) - 1) * step) / 2;
      g.forEach((c, k) => {
        for (let j = 0; j < c; j++, i++) {
          const gx = x0 + i * step;
          if (k === o.extra && j === c - 1)
            shapes.push({ circle: [q(gx), q(y), q(step * 0.56)], fill: 'hold' });
          shapes.push(good(k, gx, y, step + 3, !!o.have && j >= o.have[k]));
        }
      });
    };

    // Round and the next order.
    text(ended ? 'Final' : `Round ${s.round + 1}/${ROUNDS}`, 40, 10, 13);
    if (!ended) {
      const up = ORDERS[s.next];
      const w = total(up.cost) * 16;
      const x = W - 24 - w / 2;
      text('Next', x - w / 2 - 22, 10, 12, 'muted');
      pile(up.cost, x, 10, 16);
      text(String(up.points), W - 11, 10, 13);
      spots.push({
        r: [x - w / 2 - 38, 0, W - (x - w / 2 - 38), 20],
        label: 'Next order',
        a11y: { label: `Next order: ${say(up.cost)} for ${countOf(up.points)}`, value: up.points },
      });
    }

    // Orders.
    const ow = 145;
    const oh = 36;
    s.orders.forEach((o, j) => {
      const { cost, points } = ORDERS[o.id];
      const x = 1 + (j % 2) * (ow + 4);
      const y = 24 + Math.floor(j / 2) * (oh + 4);
      const ready = !ended && affords(bag, cost);
      const missing = total(cost.map((c, k) => Math.max(0, c - bag[k])));
      shapes.push({
        rect: [x, y, ow, oh, 7],
        fill: ready ? 'good' : 'paper',
        line: 'ink',
        width: 1.5,
      });
      pile(cost, x + 52, y + oh / 2, 19, { have: ended ? undefined : bag });
      text(o.tip ? `${points}+${o.tip}` : String(points), x + ow - 22, y + oh / 2, o.tip ? 14 : 16);
      spots.push({
        id: `o${j}`,
        r: [x, y, ow, oh],
        label: `The ${PLACES[j]} order`,
        a11y: {
          label: `${PLACES[j][0].toUpperCase()}${PLACES[j].slice(1)} order: ${say(cost)} for ${countOf(worth(o))}`,
          value: worth(o),
          about: [
            !ended && (ready ? 'ready' : `${missing} missing`),
            o.tip > 0 && `includes a tip of ${o.tip}`,
          ],
        },
      });
    });

    // Stalls.
    const sw = 96;
    const sh = 48;
    const moves: MiniTap[] = [];
    s.stalls.forEach((st, i) => {
      const x = 1 + (i % 3) * (sw + 3);
      const y = 106 + Math.floor(i / 3) * (sh + 4);
      const free = isFree(st);
      const g = yieldOf(st);
      const options = live && free ? fillable(s, i) : [];
      const best = Math.max(0, ...options.map((j) => worth(s.orders[j])));
      const recent = s.last?.stall === i && s.step > 0;
      shapes.push({
        rect: [x, y, sw, sh, 7],
        fill: free && !ended ? 'paper' : 'soft',
        line: recent ? s.last!.by : free && !ended ? 'ink' : 'faint',
        width: recent ? 3 : 1.5,
      });
      pile(g, x + sw / 2, y + 15, 22, { extra: st.extra ? extraOf(st) : -1 });
      const span = st.room * 13 + (best ? 30 : 0);
      const x0 = x + (sw - span) / 2;
      for (let r = 0; r < st.room; r++) {
        const seat = st.at[r];
        shapes.push({
          circle: [q(x0 + 6.5 + r * 13), y + 37, 5],
          fill: seat ?? 'paper',
          line: seat === undefined ? 'faint' : 'ink',
          width: 1.2,
        });
      }
      if (best) {
        shapes.push({ rect: [q(x0 + st.room * 13 + 2), y + 30, 28, 14, 7], fill: 'good' });
        text(`+${best}`, x0 + st.room * 13 + 16, y + 37, 11);
      }
      spots.push({
        id: `s${i}`,
        r: [x, y, sw, sh],
        label: `Stall ${i + 1}`,
        a11y: {
          label: `Stall ${i + 1}: ${say(g)}`,
          about: [
            st.extra && 'one extra',
            !free ? 'full' : st.room > 1 && `room for ${st.room - st.at.length}`,
            st.at.length > 0 && `taken by ${st.at.map((a) => `{${a}}`).join(' and ')}`,
            best > 0 && `fills an order for up to ${countOf(best)}`,
          ],
        },
      });
      if (!live || !free) return;
      const from = `scene:s${i}`;
      const ask = 'Fill an order, or keep your goods';
      for (const j of options) {
        const o = s.orders[j];
        moves.push({
          from,
          to: `scene:o${j}`,
          move: ['run', { stall: i, order: j }],
          ask,
          a11y: {
            label: `Fill the ${PLACES[j]} order for ${countOf(worth(o))} from stall ${i + 1}`,
            thing: 'fill',
            value: worth(o),
            about: [`takes ${say(g)}`, `pays ${say(ORDERS[o.id].cost)}`],
          },
        });
      }
      const move: [string, { stall: number; order: number }] = ['run', { stall: i, order: -1 }];
      moves.push(
        options.length
          ? {
              from,
              to: 'scene:keep',
              move,
              ask,
              a11y: {
                label: `Take ${say(g)} at stall ${i + 1} and keep your goods`,
                thing: 'keep',
              },
            }
          : {
              to: from,
              move,
              a11y: { label: `Take ${say(g)} at stall ${i + 1}`, thing: 'visit' },
            },
      );
    });

    // Goods held.
    const by = 211;
    const filled = (seat: number) => `${countOf(s.players[seat].filled, 'order')} filled`;
    const stack = (g: Goods, x: number, w: number, big: boolean) =>
      g.forEach((c, k) => {
        const gx = x + (w / 3) * (k + 0.5);
        shapes.push(good(k, gx, by + 12, big ? 22 : Math.min(17, Math.floor(w / 3)), !c));
        text(String(c), gx, by + 30, big ? 13 : 11, c ? 'ink' : 'faint');
      });
    const rivals = s.players.map((_, i) => i).filter((i) => i !== who);
    const canKeep = moves.some((m) => m.to === 'scene:keep');
    const mine = n === 2 ? 100 : n === 3 ? 84 : 72;
    shapes.push({ rect: [1, by, mine, 38, 8], fill: 'soft', line: who, width: 2.5 });
    stack(bag, 1, mine, n < 4);
    spots.push({
      r: [1, by, mine, 38],
      label: 'Your goods',
      a11y: { label: `{${who}'s} goods: ${say(bag)}`, about: [filled(who)] },
    });
    let x = mine + 6;
    if (!ended && !watching) {
      // Kept in place between turns so the row holds still.
      const kw = n === 2 ? 84 : 46;
      const r: [number, number, number, number] = [x, by, kw, 38];
      shapes.push({
        rect: [...r, 8],
        fill: canKeep ? 'paper' : 'soft',
        line: canKeep ? 'ink' : 'faint',
        width: 1.5,
      });
      const ink = canKeep ? 'ink' : 'faint';
      if (n === 2) text('Keep goods', x + kw / 2, by + 19, 12, ink);
      else {
        text('Keep', x + kw / 2, by + 12.5, 10.5, ink);
        text('goods', x + kw / 2, by + 26, 10.5, ink);
      }
      if (canKeep) spots.push({ id: 'keep', r, label: 'Keep goods' });
      x += kw + 5;
    }
    const each = Math.min(110, (W - x + 3) / rivals.length);
    rivals.forEach((seat, j) => {
      const r: [number, number, number, number] = [
        q(W - 1 - (rivals.length - j) * each + 4),
        by,
        q(each - 4),
        38,
      ];
      shapes.push({ rect: [...r, 6], fill: 'paper', line: seat, width: 2 });
      stack(s.players[seat].bag, r[0], r[2], false);
      spots.push({
        r,
        label: 'Other goods',
        a11y: { label: `{${seat}'s} goods: ${say(s.players[seat].bag)}`, about: [filled(seat)] },
      });
    });

    const left = RUNNERS - Math.floor(s.step / n);
    const news = s.last ? tell(s.last) : '';
    const turn =
      s.round === ROUNDS - 1 && left === 1
        ? 'Last errand. Choose a stall'
        : `Choose a stall for your ${left === RUNNERS ? 'first' : 'second'} errand`;
    return {
      prompt: ended ? 'The market is closed' : live ? turn : news,
      a11y: {
        label: ended
          ? 'The market is closed'
          : `${news && live ? `${news}. ` : ''}Round ${s.round + 1} of ${ROUNDS}`,
        about: ended
          ? []
          : [
              'untaken stalls gain an extra good and open orders a 1 point tip each round',
              `turn order: ${s.line.map((a) => `{${a}}`).join(', ')}`,
            ],
      },
      scores: scores(s),
      unit: 'points',
      parts: [{ a11y: 'Market', scene: { width: W, height: H, shapes, spots } }],
      moves,
    };
  },
});
