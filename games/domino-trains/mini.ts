import {
  countOf,
  type Domino,
  defineMini,
  dominoName,
  isDouble,
  type MiniMove,
  type MiniPart,
  type MiniPile,
  type MiniTap,
  miniButton,
  otherHalf,
} from 'zolvery';
import { DEALT, type Event, endOf, hubTile, mayUse, plays, usable, type View } from './rules';

const name = (d: Domino) => dominoName(d).toLowerCase();
const flip = (d: Domino) => `${d[1]}${d[0]}` as Domino;
const goal = 'fewest pips wins';

function news(e: Event, n: number) {
  const who = `{${e.seat}}`;
  if (e.kind !== 'lay') {
    const did = `${who} ${e.kind === 'draw' ? 'drew' : 'passed'}`;
    return e.gate ? `${did} and opened a train` : did;
  }
  if (e.again) return `${who} played a double`;
  const where = e.train === n ? 'the shared train' : `{${e.train}'s} train`;
  return `${who} played ${name(e.tile!)} on ${where}`;
}

export default defineMini<View>({
  watch: false,
  scored: true,
  accent: 'stone',
  settings: { rounds: '1' },
  things: {
    lay: { icon: 'place', aliases: ['lay', 'put down', 'build'] },
    draw: { icon: 'draw', aliases: ['boneyard', 'take a domino'], about: ['draws one domino'] },
    pass: { icon: 'pass', aliases: ['knock'] },
    shared: { label: 'shared train', aliases: ['common train', 'public train', 'community'] },
    mine: { label: 'my train', aliases: ['your train', 'own train', 'private train'] },
  },
  view(v, { me, myTurn, result, watching, room }) {
    const small = room === 'watch';
    const n = v.left.length;
    const others = Array.from({ length: n - 1 }, (_, k) => (me + 1 + k) % n);

    if (v.over) {
      const { out, hands, added } = v.over;
      const next = miniButton('Next round', ['next'], 'next', {
        label: 'Start the next round',
        about: [`the next hub is double ${v.hub - 1}`],
      });
      const order = [me, ...others].sort((a, b) => added[a] - added[b]);
      const said = (s: number) => `{${s}} had ${countOf(added[s], 'pip')} left`;
      const parts: MiniPart[] = [
        small || n > 4
          ? {
              a11y: 'Pips left',
              roster: {
                players: order.map((s) => ({ seat: s, tag: `+${added[s]}`, a11y: said(s) })),
              },
            }
          : {
              a11y: 'Dominoes left',
              table: {
                look: 'rows',
                piles: order
                  .filter((s) => hands[s].length)
                  .map((s) => ({
                    seat: s,
                    value: `+${added[s]}`,
                    label: 'pips',
                    cards: hands[s].slice(0, 24).map((domino) => ({ domino })),
                    a11y: said(s),
                  })),
              },
            },
      ];
      if (!result && myTurn) parts.push(next.part);
      return {
        prompt: out === null ? 'Nobody can move' : `{${out}} went out`,
        a11y: {
          label: `Round ${v.round + 1} is over`,
          about: [out === null && 'nobody could move', goal],
        },
        parts,
        moves: next.moves,
      };
    }

    const ways = myTurn ? plays(v, me, v.tiles) : [];
    const latest = v.events[v.events.length - 1];
    let laid: Event | undefined;
    for (const e of v.events) if (e.kind === 'lay') laid = e;
    const where = (i: number) => (i === n ? 'the shared train' : `{${i}'s} train`);
    const short = (i: number) =>
      i === n ? 'Shared' : i === me && !watching ? 'Yours' : n === 2 && !watching ? 'Theirs' : '';

    const moves: MiniMove[] = [];
    v.tiles.forEach((tile, k) => {
      const here = ways.filter((p) => p.tile === tile);
      for (const p of here) {
        const after = otherHalf(tile, endOf(v, p.train));
        const final = v.tiles.length === 1;
        const m: MiniTap = {
          move: ['lay', { tile, train: p.train }],
          a11y: {
            label: `Play ${name(tile)} on ${where(p.train)}`,
            thing: 'lay',
            aliases:
              p.train === n
                ? [`${name(tile)} on shared`]
                : p.train === me
                  ? [`${name(tile)} on mine`]
                  : undefined,
            about: [
              final ? 'your last domino, ends the round' : `leaves ${after}`,
              !final && isDouble(tile) && 'extra turn',
              p.train === me && v.trains[me].open && 'closes your train',
            ],
          },
        };
        const to = `hand:${k}`;
        if (here.length === 1) moves.push({ ...m, to });
        else if (small) moves.push({ ...m, to, label: short(p.train) || `{${p.train}}` });
        else moves.push({ ...m, from: to, to: `table:t${p.train}`, ask: 'Pick a train' });
      }
    });
    if (myTurn && !ways.length) {
      const opens = !v.trains[me].open && 'opens your train to everyone';
      moves.push(
        v.yard
          ? {
              auto: ['draw'],
              label: 'Draw',
              to: small ? `table:t${n}` : undefined,
              a11y: { label: 'Draw a domino', thing: 'draw' },
            }
          : {
              auto: ['pass'],
              label: 'Pass',
              to: small ? `table:t${n}` : undefined,
              a11y: { label: 'Pass', thing: 'pass', about: [opens] },
            },
      );
    }

    // Dominoes stand upright here, so each end shows its open half on top.
    const piles: MiniPile[] = [n, ...others, me].map((i) => {
      const t = v.trains[i];
      const end = endOf(v, i);
      const top = t.tiles[t.tiles.length - 1];
      const fresh = laid?.train === i;
      const can = watching || mayUse(v, me, i);
      const word = short(i) || (t.open ? 'Open' : 'Closed');
      return {
        id: `t${i}`,
        card: {
          domino: top ? flip(top) : hubTile(v.hub),
          tone: fresh ? 'accent' : undefined,
          dim: !top || undefined,
        },
        seat: i < n ? i : undefined,
        label: `${word} ${end}`,
        dim: !can || undefined,
        a11y: {
          label: `${i === n ? 'Shared train' : `{${i}'s} train`}, needs ${end}`,
          thing: i === n ? 'shared' : i === me && !watching ? 'mine' : undefined,
          value: end,
          about: [
            top ? countOf(t.tiles.length, 'domino', 'dominoes') : 'no dominoes yet',
            i < n && (t.open ? 'open to everyone' : 'closed to others'),
            fresh && 'just played on',
          ],
        },
      };
    });

    const single = v.rounds === 1;
    const parts: MiniPart[] = [];
    if (!small)
      parts.push({
        optional: true,
        a11y: 'Round',
        stats: [
          { label: 'Hub', value: v.hub, a11y: `Hub is double ${v.hub}` },
          { label: 'To draw', value: v.yard, a11y: `${v.yard} left to draw` },
          ...(single ? [] : [{ label: 'Round', value: v.round + 1, of: v.rounds }]),
        ],
      });
    if (!small && !single)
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
    parts.push({
      a11y: 'Trains',
      directions: false,
      table: { look: n > 4 ? 'spread' : 'row', piles, most: n + 1 },
    });
    if (!watching)
      parts.push({
        a11y: 'Your dominoes',
        hand: {
          most: DEALT[n],
          cards: v.tiles.map((domino) =>
            v.drawn === domino ? { domino, a11y: { about: ['just drawn'] } } : { domino },
          ),
        },
      });

    const needs = [...new Set(usable(v, me).map((i) => endOf(v, i)))].sort((a, b) => a - b);
    let prompt = '';
    if (myTurn) {
      if (!ways.length) prompt = v.yard ? 'Nothing fits. Draw' : 'Nothing fits. Pass';
      else if (latest?.seat === me && latest.again)
        prompt = latest.kind === 'draw' ? 'You drew a match' : 'Double! Go again';
      else prompt = `Match ${needs.join(', ')}`;
    } else if (latest && !result) prompt = news(latest, n);

    return {
      prompt,
      ...(single ? { scores: v.left, unit: 'left' } : {}),
      a11y: {
        label: watching ? `Hub is double ${v.hub}` : `You can match ${needs.join(', ')}`,
        about: [latest && news(latest, n), `${v.yard} left to draw`, goal],
      },
      parts,
      moves,
    };
  },
});
