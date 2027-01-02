import { defineMini, type MiniChoice, type MiniMove, type MiniPart } from 'zolvery';
import { above, isPair, MEYER, nameOf, rankOf, rollOf, type State } from './rules';

/** A spread of claims that fits a small screen. */
function offer(open: number[], known: number | null, most: number) {
  if (open.length <= most) return open;
  const out = new Set<number>([MEYER]);
  if (known !== null && open.includes(known)) out.add(known);
  for (const v of open.slice(0, Math.ceil(most / 2))) out.add(v);
  const step = open.length / (most - out.size + 1);
  for (let i = 1; out.size < most && i * step < open.length; i++)
    out.add(open[Math.floor(i * step)]);
  for (const v of open) if (out.size < most) out.add(v);
  return [...out].sort((a, b) => rankOf(a) - rankOf(b));
}

export default defineMini<State>({
  scored: true,
  accent: 'stone',
  players: 3,
  lines: 2,
  things: {
    lift: {
      icon: 'challenge',
      aliases: ['liar', 'call', 'challenge', 'doubt it', 'bluff', 'check'],
    },
    pass: { icon: 'pass', aliases: ['pass', 'pass on', 'blind'] },
    claim: { icon: 'bid', aliases: ['claim', 'bid', 'say'] },
  },
  view(v, { me, myTurn, result, room, watching }) {
    const t = v.tally;
    const e = v.past[v.past.length - 1];
    const c = v.claim;
    const news = e
      ? `{${e.caller}} lifted on ${nameOf(e.claim.value)} and found ${nameOf(rollOf(e.dice))}. {${e.loser}} {${e.loser}:lose|loses} a life`
      : '';
    const known = !watching && v.dice.length ? rollOf(v.dice) : null;
    const parts: MiniPart[] = [];
    const moves: MiniMove[] = [];
    const fresh = !c && !v.holding && !!e;

    if (fresh || (result && e)) {
      parts.push({ a11y: 'Dice under the cup', dice: { dice: e.dice, most: 2 } });
      parts.push({
        optional: true,
        a11y: 'Last round',
        stats: [
          { label: 'Claimed', value: nameOf(e.claim.value) },
          {
            label: e.lied ? 'Bluff' : 'True',
            value: nameOf(rollOf(e.dice)),
            tone: e.lied ? 'bad' : 'good',
          },
        ],
      });
    } else {
      parts.push({
        optional: myTurn && v.holding,
        a11y: 'Current claim',
        stats: [
          {
            label: c ? (c.blind ? 'Unseen claim' : 'Claim') : 'No claim',
            value: c ? nameOf(c.value) : '–',
            look: 'prize',
            a11y: c ? `{${c.seat}} claimed ${nameOf(c.value)}` : 'No claim yet',
          },
        ],
      });
      if (known !== null)
        parts.push({
          a11y: `Your dice: ${nameOf(known)}`,
          dice: { dice: v.dice, most: 2, total: known },
        });
    }

    let prompt: string;
    if (result) prompt = news || 'The game ended early';
    else if (!myTurn)
      prompt = fresh
        ? news
        : c
          ? `{${c.seat}} claimed ${nameOf(c.value)}`
          : `{${t.turn}} {${t.turn}:open|opens} the round`;
    else if (v.holding) {
      const list = offer(
        above(c?.value ?? null),
        known,
        room === 'watch' ? 6 : room === 'tall' ? 12 : 8,
      );
      parts.push({
        id: 'claims',
        a11y: 'Claims, weakest first',
        choices: {
          look: 'chips',
          cols: 4,
          items: list.map((x) => ({ id: `c${x}`, label: nameOf(x), on: x === known })),
        },
      });
      for (const x of list)
        moves.push({
          to: `claims:c${x}`,
          move: ['claim', x],
          a11y: {
            label: `Claim ${nameOf(x)}`,
            thing: 'claim',
            value: rankOf(x),
            about: [
              isPair(x) && 'a pair',
              known !== null && (rankOf(x) > rankOf(known) ? 'a bluff' : 'true'),
            ],
          },
        });
      prompt =
        known === null
          ? `Claim above ${nameOf(c!.value)} without looking`
          : `You have ${nameOf(known)}. ${c ? `Claim above ${nameOf(c.value)}` : 'What do you claim?'}`;
    } else {
      const items: MiniChoice[] = [];
      if (!c) {
        items.push({ id: 'roll', label: 'Roll', main: true });
        moves.push({ auto: ['roll'], to: 'act:roll', a11y: 'Roll under the cup' });
      } else {
        if (c.value !== MEYER) {
          items.push({ id: 'roll', label: 'Roll', main: true });
          moves.push({
            to: 'act:roll',
            move: ['roll'],
            a11y: { label: 'Believe it and roll', icon: 'roll' },
          });
        }
        items.push({ id: 'lift', label: 'Lift cup', main: c.value === MEYER });
        moves.push({
          to: 'act:lift',
          move: ['lift'],
          a11y: { label: 'Lift the cup', thing: 'lift' },
        });
        if (c.value !== MEYER) {
          items.push({ id: 'pass', label: 'Pass on' });
          moves.push({
            to: 'act:pass',
            move: ['pass'],
            a11y: { label: 'Pass it on unseen', thing: 'pass' },
          });
        }
      }
      parts.push({ id: 'act', a11y: 'Actions', choices: { items, cols: items.length } });
      prompt = c
        ? `{${c.seat}} claims ${nameOf(c.value)}${c.blind ? ' unseen' : ''}`
        : news || 'Roll to open';
    }
    return {
      prompt,
      private: known !== null,
      a11y: {
        label: `Round ${t.round}. ${c ? `{${c.seat}} claims ${nameOf(c.value)}` : 'No claim yet'}`,
        about: [
          known !== null && `you know the dice show ${nameOf(known)}`,
          watching ? false : `you have ${t.scores[me]} lives`,
          'ranking: 21 beats pairs, pairs beat 65 down to 31',
        ],
      },
      parts,
      moves,
    };
  },
});
