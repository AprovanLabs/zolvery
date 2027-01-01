import {
  type Domino,
  type DominoPlay,
  defineMini,
  dominoId,
  dominoName,
  isDouble,
  layDomino,
  lineEnds,
  type MiniMove,
  type MiniPart,
  type MiniPile,
  type MiniStat,
  type MiniTap,
  miniButton,
} from 'zolvery';
import { choices, count, type Event, points, toFive, type View, weight, worth } from './rules';

const name = (d: Domino) => dominoName(d).toLowerCase();
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const flip = (d: Domino) => `${d[1]}${d[0]}` as Domino;

function news(e: Event) {
  const who = `{${e.seat}}`;
  if (e.kind === 'draw') return `${who} drew ${e.n}`;
  if (e.kind === 'pass') return `${who} passed`;
  return e.n ? `${who} scored ${e.n}` : '';
}

export default defineMini<View>({
  watch: false,
  scored: true,
  accent: 'sea',
  things: {
    lay: { icon: 'place', aliases: ['lay', 'put down'] },
    draw: { icon: 'draw', aliases: ['boneyard', 'take a domino'], about: ['draws until one fits'] },
    pass: { icon: 'pass', aliases: ['knock'] },
  },
  view(v, { me, myTurn, result, watching, room }) {
    const small = room === 'watch';
    const seats = v.left.length;
    const goal = `first to ${v.target} wins`;

    if (v.over) {
      const { winner, blocked, bonus, hands } = v.over;
      const early = !blocked && winner !== null && hands[winner].length > 0;
      const title =
        winner === null
          ? 'Blocked. Nobody scores'
          : early
            ? `{${winner}} reached ${v.target}`
            : `${blocked ? 'Blocked. ' : ''}{${winner}} won the round${bonus ? `, +${bonus}` : ''}`;
      const next = miniButton('Next round', ['next'], 'next', {
        label: 'Start the next round',
        about: [winner !== null && `{${winner}} {${winner}:start|starts}`],
      });
      const order = Array.from({ length: seats }, (_, k) => (me + 1 + k) % seats).filter(
        (s) => hands[s].length,
      );
      const said = (s: number) => ({
        label: `{${s}} had ${plural(weight(hands[s]), 'pip')} left`,
        about: [!blocked && !early && `worth ${toFive(weight(hands[s]))} points`],
      });
      const parts: MiniPart[] = [
        small
          ? {
              a11y: 'Pips left',
              stats: order.map((s) => ({
                label: seats === 2 && !watching ? (s === me ? 'You' : 'Them') : 'Pips',
                value: weight(hands[s]),
                tone: s,
                a11y: said(s),
              })),
            }
          : {
              a11y: 'Dominoes left',
              table: {
                look: 'rows',
                piles: order.map((s) => ({
                  seat: s,
                  value: weight(hands[s]),
                  label: 'pips',
                  cards: hands[s].slice(0, 24).map((domino) => ({ domino })),
                  a11y: said(s),
                })),
              },
            },
      ];
      if (!result && myTurn) parts.push(next.part);
      return {
        prompt: title,
        a11y: {
          label: `Round ${v.round + 1} is over`,
          about: [
            blocked && 'nobody could move',
            winner === null
              ? 'the lightest hands tied'
              : !early && `{${winner}} scored ${bonus} for the pips left over`,
            !result && goal,
          ],
        },
        parts,
        moves: next.moves,
      };
    }

    const t = v.line.tiles;
    const ends = lineEnds(v.line);
    const total = count(v.line);
    const ways = myTurn ? choices(v.line, v.tiles) : [];
    const at = (p: DominoPlay) => ends![p.end === 'left' ? 0 : 1];
    let laid: Event | undefined;
    for (const e of v.events) if (e.kind === 'lay') laid = e;
    const lastId = laid?.tile ? dominoId(laid.tile) : null;

    const moves: MiniMove[] = [];
    v.tiles.forEach((tile, i) => {
      const here = ways.filter((p) => p.tile === tile);
      for (const p of here) {
        const n = worth(v.line, p);
        const after = layDomino(v.line, p.tile, p.end);
        const open = lineEnds(after)!;
        const where = ends ? `on the ${at(p)}` : 'to start';
        const m: MiniTap = {
          move: ['lay', { tile: p.tile, end: p.end }],
          a11y: {
            label: `Play ${name(tile)} ${where}`,
            thing: 'lay',
            value: n,
            about: [
              n ? `scores ${n} points` : `makes ${count(after)}, scores nothing`,
              n > 0 && v.scores[me] + n >= v.target && 'wins the game',
              v.tiles.length === 1 && 'your last domino, wins the round',
              `leaves ends ${open[0]} and ${open[1]}`,
            ],
          },
        };
        const to = `hand:${i}`;
        if (here.length === 1) moves.push({ ...m, to });
        else if (small || t.length === 1)
          moves.push({ ...m, to, label: `On ${at(p)}${n ? ` +${n}` : ''}`, mark: p.end });
        else moves.push({ ...m, from: to, to: `table:${p.end}`, ask: 'Pick an end' });
      }
    });
    if (myTurn && !ways.length)
      moves.push(
        v.yard
          ? {
              auto: ['draw'],
              label: 'Draw',
              to: small ? 'table:right' : undefined,
              a11y: { label: 'Draw dominoes', thing: 'draw' },
            }
          : {
              auto: ['pass'],
              label: 'Pass',
              to: small ? 'table:right' : undefined,
              a11y: { label: 'Pass', thing: 'pass' },
            },
      );

    // Dominoes stand upright here, so each end shows its open half on top.
    const endPile = (side: 'left' | 'right'): MiniPile => {
      const d = side === 'left' ? t[0] : t[t.length - 1];
      const n = ends![side === 'left' ? 0 : 1];
      const fresh = dominoId(d) === lastId;
      return {
        id: side,
        card: { domino: side === 'left' ? d : flip(d), tone: fresh ? 'accent' : undefined },
        label: `${side === 'left' ? 'Left' : 'Right'} ${n}`,
        seat: fresh ? laid!.seat : undefined,
        a11y: {
          label: `${side === 'left' ? 'Left' : 'Right'} end, ${n}`,
          value: isDouble(d) ? n * 2 : n,
          about: [`${name(d)}`, isDouble(d) && `double counts ${n * 2}`, fresh && 'just played'],
        },
      };
    };
    const piles: MiniPile[] = !t.length
      ? [{ card: null, label: 'Empty table', a11y: 'The table is empty' }]
      : t.length === 1
        ? [
            {
              id: 'right',
              card: { domino: t[0], tone: 'accent' },
              seat: laid?.seat,
              label:
                ends![0] === ends![1]
                  ? `Both ends ${ends![0]}`
                  : `Ends ${ends![0]} and ${ends![1]}`,
              a11y: `${name(t[0])}, open ends ${ends![0]} and ${ends![1]}`,
            },
          ]
        : [endPile('left'), endPile('right')];

    const others = Array.from({ length: seats - 1 }, (_, k) => (me + 1 + k) % seats);
    const stats: MiniStat[] = [
      {
        label: 'Ends total',
        value: ends ? total : '–',
        tone: points(v.line) ? 'accent' : undefined,
        a11y: ends ? `Ends total ${total}` : 'No dominoes played',
      },
      { label: 'To draw', value: v.yard, a11y: `${v.yard} left to draw` },
    ];
    if (seats === 2 && !watching)
      stats.push({
        label: 'They hold',
        value: v.left[1 - me],
        a11y: `{${1 - me}} {${1 - me}:hold|holds} ${v.left[1 - me]}`,
      });
    else stats.push({ label: 'Goal', value: v.target, a11y: `First to ${v.target} wins` });

    const parts: MiniPart[] = [];
    if (!small) parts.push({ optional: true, a11y: 'Round', stats });
    if (!small && (seats > 2 || watching))
      parts.push({
        optional: true,
        a11y: 'Dominoes held',
        roster: {
          look: 'strip',
          players: (watching ? [me, ...others] : others).map((seat) => ({
            seat,
            tag: `${v.left[seat]} left`,
            on: v.turn === seat,
            a11y: `{${seat}}, ${v.left[seat]} left`,
          })),
        },
      });
    parts.push({ a11y: 'Line of dominoes', table: { look: 'row', piles, most: 2 } });
    if (!watching)
      parts.push({
        a11y: 'Your dominoes',
        hand: {
          most: seats > 3 ? 5 : 7,
          cards: v.tiles.map((domino) =>
            v.drawn.includes(domino) ? { domino, a11y: { about: ['just drawn'] } } : { domino },
          ),
        },
      });

    let from = v.events.length;
    while (from > 0 && !(v.events[from - 1].seat === me && v.events[from - 1].kind === 'lay'))
      from--;
    const recent = v.events.slice(from).map(news).filter(Boolean);
    const latest = v.events[v.events.length - 1];
    const need = ends ? (ends[0] === ends[1] ? `${ends[0]}` : `${ends[0]} or ${ends[1]}`) : '';
    let prompt = '';
    if (myTurn) {
      if (!ways.length) prompt = v.yard ? 'Nothing fits. Draw' : 'Nothing fits. Pass';
      else if (!ends) prompt = 'You start. Pick any domino';
      else if (recent.length && !small) prompt = `${recent[recent.length - 1]}. Match ${need}`;
      else prompt = `Match ${need}`;
    } else if (latest && !result)
      prompt = news(latest) || `{${latest.seat}} played ${name(latest.tile!)}`;

    return {
      prompt,
      a11y: {
        label: ends
          ? `Open ends ${ends[0]} and ${ends[1]}, totaling ${total}`
          : `Round ${v.round + 1} is starting`,
        about: [
          laid && `{${laid.seat}} played ${name(laid.tile!)}${laid.n ? ` for ${laid.n}` : ''}`,
          ...v.events
            .slice(from)
            .filter((e) => e.kind !== 'lay')
            .slice(-2)
            .map(news),
          goal,
        ],
      },
      parts,
      moves,
    };
  },
});
