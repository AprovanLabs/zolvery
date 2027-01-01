import {
  beats,
  cardName,
  defineMini,
  isRed,
  MINI_SUITS,
  type MiniA11y,
  type MiniPiece,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  miniButton,
  type PlayingCard,
  rankLabel,
  type Suit,
  sortHand,
  suitName,
  suitOf,
  trickWinner,
} from 'zolvery';
import {
  beaten,
  begun,
  type Finished,
  legal,
  made,
  mine,
  type State,
  sizeOf,
  TRIES,
  tableOf,
} from './rules';

const NAMES = ['You', 'Left', 'Partner', 'Right'];
const SUITS: Suit[] = ['S', 'H', 'C', 'D'];
const tricks = (n: number) => `${n} ${n === 1 ? 'trick' : 'tricks'}`;
const tries = (n: number) => `${n} ${n === 1 ? 'try' : 'tries'}`;
const up = (w: string) => w[0].toUpperCase() + w.slice(1);
const low = (c: PlayingCard) => cardName(c).toLowerCase();
const suitPiece = (s: Suit): MiniPiece => ({
  mark: MINI_SUITS[s],
  tone: isRed(s) ? 'red' : 'dark',
});
const whose = (h: number) => (h === 0 ? 'your hand' : "partner's hand");
const took = (f: Finished) => `${NAMES[f.winner]} took the trick`;
const handName = (h: number) =>
  h === 0 ? 'Your hand' : h === 2 ? "Partner's hand" : `${NAMES[h]} defender`;

type Box = [number, number, number, number];

export default defineMini<State>({
  accent: 'sea',
  watch: false,
  things: {
    hint: { icon: 'choose', aliases: ['hint', 'clue', 'tip', 'suggest a card'] },
    again: { icon: 'yes', aliases: ['retry', 'next try', 'start again'] },
    over: { icon: 'discard', aliases: ['restart', 'reset', 'retry', 'next try'] },
  },
  view(s, { myTurn, result }) {
    const { deal, played } = s;
    const { target, trump } = deal;
    const size = sizeOf(deal);
    const t = tableOf(deal, played);
    const last: Finished | undefined = t.done[t.done.length - 1];
    const live = myTurn && !result;
    const lost = beaten(deal, t);
    const won = made(deal, t);
    const can = live && !lost && !won;
    const options = can ? legal(t) : [];
    const at = trump ? SUITS.indexOf(trump) : 0;
    const suits = [...SUITS.slice(at), ...SUITS.slice(0, at)];
    const hands = t.hands.map((h) => sortHand(h, { suits }));
    const led = t.trick.length ? suitOf(t.trick[0].card) : null;
    const spare = size - target - (t.done.length - t.taken);
    const trumpSaid = trump ? `${suitName(trump)} are trump` : 'no trump';
    const score = `${t.taken}/${target}`;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];

    if (s.line && !live) {
      const line = tableOf(deal, s.line).done;
      const h = 41;
      line.forEach((f, i) => {
        const y = i * h;
        shapes.push({ text: `${i + 1}`, at: [10, y + 18], size: 14, fill: 'muted' });
        f.plays.forEach((p, k) => {
          const x = 24 + k * 69;
          shapes.push({
            card: {
              card: p.card,
              on: p.seat === f.winner || undefined,
            },
            r: [x + 8, y + 1, 48, 24],
          });
          if (mine(p.seat)) shapes.push({ rect: [x + 8, y + 28, 48, 11, 5], fill: 'tint' });
          shapes.push({
            text: NAMES[p.seat],
            at: [x + 32, y + 33.5],
            size: 10,
            fill: mine(p.seat) ? 'ink' : 'muted',
          });
        });
        spots.push({
          r: [0, y, 300, h - 2],
          label: `Trick ${i + 1}`,
          a11y: {
            label: `Trick ${i + 1}, ${NAMES[f.winner]} ${f.winner ? 'wins' : 'win'}`,
            about: f.plays.map(
              (p, k) =>
                `${NAMES[p.seat]} ${k ? (p.seat ? 'plays' : 'play') : p.seat ? 'leads' : 'lead'} the ${low(p.card)}`,
            ),
          },
        });
      });
      return {
        score,
        prompt: 'One way to make it',
        a11y: {
          label: `Out of tries. Here is one way to take ${target} of ${size} tricks, ${trumpSaid}`,
        },
        parts: [
          {
            a11y: 'One winning line',
            scene: { width: 300, height: line.length * h, accent: 'sea', shapes, spots },
          },
        ],
      };
    }

    const W = 300;
    const tools = can;
    // Header: trump, tries, and the tools.
    if (trump) {
      shapes.push({ piece: suitPiece(trump), at: [10, 15], size: 24 });
      shapes.push({ text: 'Trump', at: [42, 15], size: 13, fill: 'ink' });
    } else shapes.push({ text: 'No trump', at: [36, 15], size: 13, fill: 'ink' });
    shapes.push({ text: `Try ${s.tries}/${TRIES}`, at: [100, 15], size: 13, fill: 'muted' });
    spots.push({
      r: [0, 0, 128, 30],
      label: up(trumpSaid),
      a11y: { label: `${up(trumpSaid)}, try ${s.tries} of ${TRIES}` },
    });

    const moves: MiniTap[] = [];
    const tool = (id: string, label: string, x: number, w: number, on: boolean) => {
      const r: Box = [x, 0, w, 30];
      shapes.push({
        rect: [...r, 14],
        fill: on ? 'paper' : 'soft',
        line: on ? 'ink' : 'faint',
        width: 1.5,
      });
      shapes.push({ text: label, at: [x + w / 2, 15], size: 12, fill: on ? 'ink' : 'muted' });
      if (on) spots.push({ id, r, label });
    };
    if (tools) {
      const hintable = !!s.level && !s.hint && !s.lost;
      const again = s.tries < TRIES && begun(s);
      if (s.level) tool('hint', 'Hint', 148, 58, hintable);
      tool('over', 'Start over', 212, 86, again);
      if (hintable)
        moves.push({
          to: 'scene:hint',
          move: ['hint'],
          a11y: {
            label: 'Get a hint',
            thing: 'hint',
            about: ['marks a card that keeps the target in reach'],
          },
        });
      if (again)
        moves.push({
          to: 'scene:over',
          move: ['retry'],
          confirm: true,
          label: `Start try ${s.tries + 1}`,
          ask: `Give up this try and start try ${s.tries + 1}?`,
          a11y: {
            label: `Start over on try ${s.tries + 1}`,
            thing: 'over',
            about: [`spends this try, ${tries(TRIES - s.tries)} left`],
          },
        });
    }

    const best = trickWinner(t.trick, { trump });
    const own = (h: number, y: number) => {
      const on = can && t.turn === h;
      shapes.push({ rect: [0, y, W, 52, 10], fill: on ? 'tint' : 'soft' });
      shapes.push({ text: NAMES[h], at: [W / 2, y + 8], size: 11, fill: on ? 'ink' : 'muted' });
      const cw = 45;
      const gap = 4;
      const x0 = (W - (hands[h].length * (cw + gap) - gap)) / 2;
      hands[h].forEach((card, i) => {
        const r: Box = [x0 + i * (cw + gap), y + 16, cw, 32];
        const ok = on && options.includes(card);
        const hinted = can && s.hint === card;
        shapes.push({ card: { card, dim: (on && !ok) || undefined, on: hinted || undefined }, r });
        spots.push({
          id: card,
          r,
          a11y: {
            label: `${h ? "Partner's" : 'Your'} ${low(card)}`,
            about: [suitOf(card) === trump && 'trump', hinted && 'the hint'],
          },
        });
        if (!ok) return;
        const wins = !!best && beats(card, best.card, led!, { trump });
        const closes = t.trick.length === 3;
        const winner = wins ? h : best?.seat;
        const ours = winner !== undefined && mine(winner);
        moves.push({
          to: `scene:${card}`,
          move: ['play', card],
          a11y: {
            label: `${led ? 'Play' : 'Lead'} the ${low(card)} from ${whose(h)}`,
            icon: 'card',
            about: [
              hinted && 'the hinted card',
              suitOf(card) === trump && 'trump',
              !!best &&
                (closes
                  ? ours
                    ? 'wins the trick for you'
                    : `${NAMES[winner!]} wins the trick`
                  : wins
                    ? 'would win the trick so far'
                    : ours
                      ? `${NAMES[winner!]} ${winner ? 'keeps' : 'keep'} the lead`
                      : `leaves ${NAMES[winner!]} winning`),
              !!led && suitOf(card) !== led && suitOf(card) !== trump && 'off suit',
              closes && ours && t.taken + 1 === target
                ? 'reaches the target'
                : closes && !ours && spare === 0 && 'loses this try',
            ],
          },
        });
      });
    };

    const top = 34;
    const mid = top + 56;
    const mh = 100;
    own(2, top);
    own(0, mid + mh + 4);

    const side = (h: number, x: number) => {
      shapes.push({ text: NAMES[h], at: [x + 46, mid + 9], size: 11, fill: 'muted' });
      suits.forEach((su, k) => {
        const y = mid + 27 + k * 20.5;
        const held = hands[h].filter((c) => suitOf(c) === su);
        if (su === led) shapes.push({ rect: [x, y - 10, 92, 20, 6], fill: 'soft' });
        shapes.push({ piece: suitPiece(su), at: [x + 11, y], size: 20 });
        if (!held.length) shapes.push({ text: '–', at: [x + 30, y], size: 14, fill: 'faint' });
        const widths = held.map((c) => (c[0] === 'T' ? 20 : 14));
        const k2 = Math.min(
          1,
          70 /
            Math.max(
              1,
              widths.reduce((m, n) => m + n, 0),
            ),
        );
        let cx = x + 23;
        held.forEach((c, j) => {
          const w = widths[j] * k2;
          shapes.push({
            text: rankLabel(c),
            at: [cx + w / 2, y],
            size: 14 * k2,
            fill: isRed(su) ? 'red' : 'ink',
          });
          cx += w;
        });
      });
      const facts = suits.map((su) => {
        const held = hands[h].filter((c) => suitOf(c) === su);
        return held.length
          ? `${suitName(su)}: ${held.map((c) => low(c).split(' ')[0]).join(', ')}`
          : `no ${suitName(su)}`;
      });
      spots.push({
        r: [x, mid, 92, mh],
        label: handName(h),
        a11y: {
          label: `${handName(h)}, ${hands[h].length} ${hands[h].length === 1 ? 'card' : 'cards'}`,
          about: facts,
        },
      });
    };
    side(1, 0);
    side(3, W - 92);

    const past = t.trick.length ? undefined : last;
    const shown = past ? past.plays : t.trick;
    shapes.push({ rect: [96, mid, 108, mh, 12], fill: 'soft' });
    const place: [number, number][] = [
      [150, mid + 82],
      [124, mid + 50],
      [150, mid + 18],
      [176, mid + 50],
    ];
    place.forEach(([cx, cy], h) => {
      const r: Box = [cx - 23, cy - 14, 46, 28];
      const k = shown.findIndex((p) => p.seat === h);
      if (k < 0) {
        shapes.push({ rect: [...r, 5], line: 'faint', width: 1.5 });
        return;
      }
      const card = shown[k].card;
      const w = past?.winner === h;
      shapes.push({ card: { card, on: w || undefined }, r });
      spots.push({
        r,
        a11y: {
          label: `${NAMES[h]} ${k ? 'played' : 'led'} the ${low(card)}`,
          about: [w && 'took the trick', !!past && 'last trick'],
        },
      });
    });

    const table = {
      a11y: past ? 'Table, with the last trick' : 'Table',
      scene: { width: W, height: mid + mh + 56, accent: 'sea' as const, shapes, spots },
    };
    const facts: MiniA11y['about'] = [
      trumpSaid,
      `try ${s.tries} of ${TRIES}`,
      !lost &&
        !won &&
        (spare
          ? `you can lose ${spare} more ${spare === 1 ? 'trick' : 'tricks'}`
          : 'you can lose no more tricks'),
      best
        ? `${NAMES[best.seat]} ${best.seat ? 'is' : 'are'} winning with the ${low(best.card)}`
        : false,
      !!last && `${took(last).replace('the trick', 'the last trick')}`,
    ];
    const goal = `Take ${target} of ${size} tricks, ${t.taken} taken`;

    if (won || result)
      return {
        score,
        prompt: won ? `You took ${tricks(target)}` : undefined,
        a11y: { label: goal, about: facts },
        parts: [table],
      };

    if (lost) {
      const left = `${tries(TRIES - s.tries)} left`;
      const go = miniButton('Try again', ['retry'], 'again', {
        label: 'Try again',
        thing: 'again',
        about: [left],
      });
      return {
        score,
        prompt: `Defense stopped you. ${up(left)}`,
        a11y: { label: `The defense stopped you. ${goal}`, about: facts },
        parts: [{ ...table, optional: true }, ...(live ? [go.part] : [])],
        moves: live ? go.moves : [],
      };
    }

    const who = t.turn === 0 ? 'Your' : "Partner's";
    let prompt = '';
    if (s.lost)
      prompt =
        s.tries < TRIES ? "This try can't be saved. Start over" : "This try can't be saved now";
    else if (s.hint) prompt = `Try the ${low(s.hint)}`;
    else if (can) {
      if (!led)
        prompt = last
          ? `${took(last)}. ${who} lead`
          : `Take ${tricks(target)}. Lead from ${whose(t.turn)}`;
      else if (suitOf(options[0]) === led) prompt = `Follow ${suitName(led)} from ${whose(t.turn)}`;
      else
        prompt = `${t.turn ? 'Partner has' : 'You have'} no ${suitName(led)}. ${trump ? 'Trump or discard' : 'Discard'}`;
    }
    return {
      score,
      prompt,
      a11y: { label: `${goal}. Play from ${whose(t.turn)}`, about: facts },
      parts: [table],
      moves: [
        ...moves.filter((m) => m.move![0] === 'play'),
        ...moves.filter((m) => m.move![0] !== 'play'),
      ],
    };
  },
});
