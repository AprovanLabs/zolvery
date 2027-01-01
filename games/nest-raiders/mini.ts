import {
  defineMini,
  type MiniA11y,
  type MiniFace,
  type MiniMove,
  type MiniPaint,
  type MiniPart,
  type MiniPiece,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type PieceArt,
  seatOrder,
} from 'zolvery';
import {
  apply,
  countOf,
  HAND,
  HOARD,
  hoards,
  hoardsIn,
  hoardWorth,
  idle,
  isRaid,
  KIND_NAMES,
  KIND_PLURALS,
  kindOf,
  looseIn,
  type Nest,
  type NestCard,
  type News,
  type Play,
  playsOf,
  ROUNDS,
  roundOf,
  SET,
  score,
  TOP,
  turnsLeft,
  type View,
} from './rules';

const GLYPHS = ['key', 'button', 'bell'];
const ACTIONS: Record<string, { name: string; brief: string }> = {
  twigs: { name: 'Twigs', brief: 'Build 2' },
  snatch: { name: 'Snatch', brief: 'Steal 1' },
  topple: { name: 'Topple', brief: 'Steal level' },
  thorns: { name: 'Thorns', brief: 'Guard' },
};

const spikes = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI) / 10 - Math.PI / 2;
    const r = i % 2 ? 27 : 45;
    pts.push(
      `${i ? 'L' : 'M'}${Math.round(50 + Math.cos(a) * r)} ${Math.round(50 + Math.sin(a) * r)}`,
    );
  }
  return `${pts.join('')}Z`;
})();

const ART: Record<string, PieceArt> = {
  key: [
    { d: 'M40 50L82 8L92 18L84 26L90 32L82 40L76 34L70 40L76 46L68 54L62 48L50 60Z' },
    { circle: [30, 70, 22] },
    { circle: [28, 72, 7], paint: 'detail' },
  ],
  button: [
    { circle: [50, 50, 41] },
    { circle: [50, 50, 28], paint: 'detail', stroke: 4 },
    { circle: [40, 40, 6], paint: 'detail' },
    { circle: [60, 40, 6], paint: 'detail' },
    { circle: [40, 60, 6], paint: 'detail' },
    { circle: [60, 60, 6], paint: 'detail' },
  ],
  bell: [
    { circle: [50, 82, 11] },
    { d: 'M50 8V20', stroke: 9 },
    { d: 'M14 75C22 67 25 58 25 44C25 10 75 10 75 44C75 58 78 67 86 75Z' },
    { d: 'M37 46Q38 36 46 33', paint: 'detail', stroke: 5 },
  ],
  twigs: [
    { d: 'M14 82L78 14L86 22L22 90Z' },
    { d: 'M18 14L90 80L82 88L12 22Z' },
    { rect: [45, 8, 10, 86, 3] },
    { rect: [28, 40, 44, 20, 6], paint: 'detail' },
  ],
  snatch: [
    { circle: [50, 69, 17] },
    {
      d: 'M50 8V56M50 29C31 29 21 42 21 58C21 69 25 75 33 79M50 29C69 29 79 42 79 58C79 69 75 75 67 79',
      stroke: 10,
    },
  ],
  topple: [
    { rect: [14, 72, 56, 19, 9] },
    { rect: [20, 53, 52, 19, 9] },
    { d: 'M34 30L80 10Q90 6 93 15Q96 24 88 28L42 48Q32 51 29 43Q26 34 34 30Z' },
    { d: 'M10 42C10 29 16 21 27 17M19 12L29 17L25 27', stroke: 7 },
  ],
  thorns: [{ d: spikes }, { circle: [50, 50, 11], paint: 'detail' }],
  nest: [
    { d: 'M8 36H92C90 66 73 83 50 83C27 83 10 66 8 36Z' },
    {
      d: 'M17 51Q50 66 83 51M27 68Q50 77 73 68M29 39L54 60M62 39L79 54',
      paint: 'detail',
      stroke: 5,
    },
  ],
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const low = (k: number) => KIND_NAMES[k].toLowerCase();
const lows = (k: number) => KIND_PLURALS[k].toLowerCase();
const some = (k: number, n: number) => (n === 1 ? `a ${low(k)}` : `${n} ${lows(k)}`);
const cardOf = (c: NestCard) => (kindOf(c) >= 0 ? some(kindOf(c), countOf(c)) : ACTIONS[c].name);
const did = (s: number, a: string, b: string) => `{${s}} {${s}:${a}|${b}}`;

function tell(e: News): string {
  if (e.weave)
    return e.built
      ? `${did(e.by, 'build', 'builds')} 1 level.`
      : `${did(e.by, 'discard', 'discards')} a card.`;
  const k = kindOf(e.card);
  const done = e.hoard ? ' Hoard complete!' : '';
  if (k >= 0) return `${did(e.by, 'stash', 'stashes')} ${some(k, countOf(e.card))}.${done}`;
  if (e.card === 'twigs') return `${did(e.by, 'build', 'builds')} ${plural(e.built, 'level')}.`;
  if (e.card === 'thorns') return `${did(e.by, 'put', 'puts')} up thorns.`;
  if (e.blocked) return `{${e.at}'s} thorns stop {${e.by}'s} raid.`;
  if (e.card === 'topple') return `${did(e.by, 'topple', 'topples')} a level of {${e.at}'s} nest.`;
  return `${did(e.by, 'snatch', 'snatches')} {${e.at}'s} ${low(e.kind)}.${done}`;
}

function after(nests: Nest[], by: number, p: Play) {
  const next = nests.map((n) => ({ ...n, held: n.held.slice() }));
  const news = apply(next, by, p);
  return { next, news };
}

const face = (c: NestCard): MiniFace => {
  const k = kindOf(c);
  if (k >= 0) {
    const n = countOf(c);
    return {
      art: GLYPHS[k],
      label: `×${n}`,
      sub: n === 1 ? KIND_NAMES[k] : KIND_PLURALS[k],
      a11y: { label: n === 1 ? KIND_NAMES[k] : `${n} ${lows(k)}`, value: n },
    };
  }
  return {
    art: c,
    label: ACTIONS[c].name,
    sub: ACTIONS[c].brief,
    tone: 'accent',
    a11y: ACTIONS[c].name,
  };
};

const W = 296;
const HEAD = 44;
const CELL = 50;
const BAR = 36;

export default defineMini<View>({
  accent: 'sky',
  scored: true,
  watch: false,
  art: ART,
  things: {
    key: { about: ['three keys make a hoard'] },
    button: { about: ['three buttons make a hoard'] },
    bell: { about: ['three bells make a hoard'] },
    twigs: { about: ['builds 2 levels'], aliases: ['sticks', 'branches'] },
    snatch: { about: ["steals a rival's loose trinket"], aliases: ['steal', 'grab'] },
    topple: { about: ["steals a level from a rival's nest"], aliases: ['knock over'] },
    thorns: { about: ['stops the next raid on you'], aliases: ['guard', 'shield'] },
    stash: { icon: 'keep', aliases: ['play', 'keep'] },
    build: { icon: 'build', aliases: ['weave', 'build with it'] },
    raid: { icon: 'attack', aliases: ['steal', 'raid'] },
    guard: { icon: 'defend', aliases: ['guard', 'protect'] },
  },
  view(v, { me, myTurn, result, watching }) {
    const n = v.nests.length;
    const live = myTurn && !result && !watching;
    const order = seatOrder(n, me + 1);
    const rowH = n === 2 ? 56 : n === 3 ? 44 : 34;
    const gap = 4;
    const H = BAR + n * rowH + (n - 1) * gap;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });
    const icon = (piece: MiniPiece, x: number, y: number, size: number) =>
      shapes.push({ piece, at: [x, y], size });
    const star = (x: number, y: number, size: number) =>
      icon({ mark: 'star', tone: 'yellow' }, x, y, size);
    const id = (seat: number, k: number | string) => `n${seat}-${k}`;
    const last = v.last;
    const hit = (seat: number, k: number | string) => {
      if (!last || last.blocked) return false;
      const where =
        last.weave || last.card === 'twigs' || last.card === 'topple'
          ? 'h'
          : last.card === 'thorns'
            ? 't'
            : last.kind;
      return where === k && (last.at === seat || (last.by === seat && (k !== 'h' || !!last.built)));
    };

    const mine = v.nests[me];
    const capped = mine.height >= TOP;
    const round = result ? 'Final nests' : `Round ${roundOf(v)} of ${ROUNDS}`;
    const acts = !watching && !result;
    text(round, acts ? 48 : 70, 15, 13);
    star(acts ? 118 : 160, 15, 16);
    text(`= ${HOARD} + height`, acts ? 162 : 204, 15, 12, 'muted');
    spots.push({
      id: 'round',
      r: [0, 0, 200, 30],
      label: round,
      a11y: { label: round, about: [`each hoard scores ${HOARD} plus nest height`] },
    });
    if (acts) {
      const word = capped ? 'Discard' : 'Build +1';
      shapes.push({
        rect: [206, 1, 89, 30, 9],
        fill: live ? 'paper' : 'soft',
        line: live ? 'ink' : 'faint',
        width: 2,
      });
      text(word, 250.5, 16, 14, live ? 'ink' : 'faint');
      spots.push({
        id: 'weave',
        r: [206, 0, 90, 32],
        label: word,
        a11y: capped ? 'Discard a card' : 'Build 1 level with a card',
      });
    }

    order.forEach((seat, row) => {
      const nest = v.nests[seat];
      const y = BAR + row * (rowH + gap);
      const cy = y + rowH / 2;
      const own = seat === me && !watching;
      const won = !!result && result.winners.includes(seat) && result.winners.length < n;
      shapes.push({
        rect: [1, y + 1, W - 2, rowH - 2, 9],
        fill: won ? 'hold' : own ? 'tint' : 'soft',
        ...(own || won ? { line: 'ink' as const, width: 1.5 } : {}),
      });
      icon({ seat }, HEAD / 2 + 1, cy, Math.min(30, rowH - 6));
      spots.push({
        id: id(seat, 'o'),
        r: [0, y, HEAD, rowH],
        label: 'Nest',
        a11y: {
          label: `{${seat}'s} nest`,
          about: [`${plural(hoards(nest), 'hoard')}, each worth ${hoardWorth(nest)}`],
        },
      });

      const big = Math.min(30, rowH - 8);
      const cell = (col: number, k: number | string, empty: boolean, a11y: MiniA11y) => {
        const x = HEAD + col * CELL;
        const lit = hit(seat, k);
        shapes.push({
          rect: [x + 2, y + 3, CELL - 4, rowH - 6, 7],
          fill: empty ? 'soft' : 'paper',
          line: lit ? 'deep' : empty ? 'faint' : 'ink',
          width: lit ? 3 : empty ? 1 : 1.5,
        });
        spots.push({ id: id(seat, k), r: [x, y, CELL, rowH], label: 'Nest', a11y });
        return x;
      };

      for (let k = 0; k < 3; k++) {
        const held = nest.held[k];
        const h = hoardsIn(held);
        const l = looseIn(held);
        const x = cell(k, k, !held, {
          label: `{${seat}'s} ${lows(k)}`,
          value: held,
          about: [h > 0 && `${plural(h, 'hoard')}, safe from raids`, `${l} loose`],
        });
        icon(
          { art: GLYPHS[k], tone: held ? 'blue' : 'gray' },
          held ? x + 15 : x + CELL / 2,
          cy,
          big,
        );
        const pips = (py: number) => {
          for (let i = 0; i < SET - 1; i++)
            shapes.push({
              circle: [x + 31 + i * 9, py, 3.3],
              fill: i < l ? 'ink' : 'paper',
              line: i < l ? 'ink' : 'muted',
              width: 1,
            });
        };
        if (!held) continue;
        if (!h) pips(cy);
        else {
          pips(cy + 7);
          if (h === 1) star(x + 35.5, cy - 5, 15);
          else if (h === 2) {
            star(x + 31, cy - 5, 12);
            star(x + 40.5, cy - 5, 12);
          } else {
            text(String(h), x + 31, cy - 5, 11);
            star(x + 40, cy - 5, 12);
          }
        }
      }
      const hx = cell(3, 'h', false, {
        label: `{${seat}'s} nest height, ${nest.height} of ${TOP}`,
        value: nest.height,
      });
      icon({ art: 'nest', tone: 'brown' }, hx + 17, cy, big);
      text(String(nest.height), hx + 38, cy, 16);
      const tx = cell(4, 't', !nest.thorns, {
        label: nest.thorns
          ? `{${seat}} {${seat}:are|is} guarded by ${plural(nest.thorns, 'thorn')}`
          : `{${seat}} {${seat}:are|is} unguarded`,
        value: nest.thorns,
      });
      if (nest.thorns) {
        icon({ art: 'thorns', tone: 'dark' }, tx + 17, cy, big);
        text(String(nest.thorns), tx + 38, cy, 16);
      } else icon({ art: 'thorns', tone: 'gray' }, tx + CELL / 2, cy, big * 0.8);
    });

    const parts: MiniPart[] = [
      {
        a11y: 'Nests',
        scene: { width: W, height: H, accent: 'sky', shapes, spots },
      },
    ];
    if (!watching && !result)
      parts.push({ a11y: 'Your hand', hand: { cards: v.hand.map(face), most: HAND } });

    const moves: MiniMove[] = [];
    const again: MiniMove[] = [];
    if (live) {
      const capped = mine.height >= TOP;
      const words = (p: Play): MiniA11y => {
        const { next, news } = after(v.nests, me, p);
        const d = score(next[me]) - score(mine);
        const plus = d > 0 && `gains ${plural(d, 'point')}`;
        const k = kindOf(p.card);
        const gather = () =>
          news.hoard
            ? 'finishes a hoard, safe from raids'
            : `${SET - looseIn(next[me].held[news.kind])} more for a ${low(news.kind)} hoard`;
        if (p.weave)
          return capped
            ? {
                label: `Discard ${cardOf(p.card)}`,
                icon: 'discard',
                value: 0,
                about: ['your nest is as high as it goes'],
              }
            : {
                label: `Build 1 level with ${cardOf(p.card)}`,
                thing: 'build',
                value: d,
                about: [`each hoard becomes worth ${hoardWorth(next[me])}`, plus],
              };
        if (k >= 0)
          return {
            label: news.hoard
              ? `Finish ${low(k)} hoard with ${some(k, countOf(p.card))}`
              : `Stash ${some(k, countOf(p.card))}`,
            thing: 'stash',
            value: d,
            about: [gather(), plus],
          };
        if (p.card === 'twigs')
          return {
            label: `Build ${plural(news.built, 'level')} with Twigs`,
            thing: 'build',
            value: d,
            about: [`each hoard becomes worth ${hoardWorth(next[me])}`, plus],
          };
        if (p.card === 'thorns')
          return {
            label: 'Put up thorns',
            thing: 'guard',
            value: d,
            about: ['stops the next raid on you', 'worth 1 point if unused'],
          };
        const lost = score(v.nests[p.at!]) - score(next[p.at!]);
        const loss = lost > 0 && `{${p.at}} loses ${plural(lost, 'point')}`;
        const blocked = news.blocked && 'their thorns stop this raid and break';
        if (news.blocked)
          return {
            label: `Break {${p.at}'s} thorns with ${ACTIONS[p.card].name}${p.kind === undefined ? '' : `, at the ${low(p.kind)}`}`,
            thing: 'raid',
            value: lost,
            about: [blocked, loss],
          };
        if (p.card === 'topple')
          return {
            label: `Topple {${p.at}}`,
            thing: 'raid',
            value: d + lost,
            about: news.blocked ? [blocked, loss] : ['takes a level', plus, loss],
          };
        return {
          label: `Snatch {${p.at}'s} ${low(p.kind!)}`,
          thing: 'raid',
          value: d + lost,
          about: news.blocked ? [blocked, loss] : [gather(), plus, loss],
        };
      };
      const askFor = (c: NestCard, options: Play[]) => {
        if (!options.length) return `${idle(c)}. ${capped ? 'Discard it' : 'Build with it'}`;
        if (c === 'twigs') return 'Tap your nest to build';
        if (c === 'thorns') return 'Tap your thorns to guard';
        if (isRaid(c) && options.every((o) => v.nests[o.at!].thorns))
          return 'All guarded. A raid only breaks thorns';
        if (c === 'snatch') return 'Choose a trinket to snatch';
        if (c === 'topple') return 'Choose a nest to topple';
        return `Tap your ${lows(kindOf(c))} to stash`;
      };

      v.hand.forEach((card, i) => {
        const from = `hand:${i}`;
        const options = playsOf(v.nests, me, card);
        const ask = askFor(card, options);
        const tap = (p: Play, to: string): MiniTap => ({
          from,
          to,
          ask,
          move: ['play', { ...p }],
          a11y: words(p),
        });
        for (const p of options) {
          const to = isRaid(card)
            ? id(p.at!, p.kind ?? 'h')
            : id(me, card === 'twigs' ? 'h' : card === 'thorns' ? 't' : kindOf(card));
          moves.push(tap(p, `scene:${to}`));
        }
        // Weaving Twigs that can be played does the same or less.
        if (card !== 'twigs' || !options.length)
          moves.push(tap({ card, weave: true }, 'scene:weave'));
        // As in the full game, a second tap on the card plays it.
        if (options.length === 1) again.push(tap(options[0], from));
      });
      moves.push(...again);
    }

    const news = last ? tell(last) : '';
    const left = turnsLeft(v, me);
    let prompt = news;
    if (result) prompt = result.forfeit !== undefined ? 'The match ended early' : 'Final nests';
    else if (live) {
      if (!news) prompt = 'Choose a card. Three alike make a hoard';
      else if (left === 1) prompt = `${news} Your last turn`;
    }
    return {
      prompt,
      a11y: {
        label: `${round}. ${result || (live && left === 1) ? news : ''}`.trim(),
        about: [
          !watching &&
            `your nest is ${plural(mine.height, 'level')} high with ${plural(hoards(mine), 'hoard')}`,
          !watching && !result && `${plural(left, 'turn')} left`,
        ],
      },
      parts,
      moves,
    };
  },
});
