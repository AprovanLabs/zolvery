import {
  defineMini,
  type MiniChoice,
  type MiniFace,
  type MiniMark,
  type MiniMove,
  type MiniPart,
  type MiniPile,
  type MiniPlayer,
  type MiniStat,
} from 'zolvery';
import {
  ACTS,
  type Act,
  type Answer,
  after,
  aimed,
  aloft,
  BLOCKS,
  CUT_AT,
  copiesFor,
  DIVE,
  forced,
  GUST,
  isKite,
  judgeFor,
  type Kite,
  legal,
  NAMES,
  type Play,
  ROUNDS,
  SNATCH,
  SOAR,
  strikes,
  TOP,
  type Turn,
  type View,
} from './rules';

const LABEL: Record<Act, string> = { climb: 'Climb', cut: 'Cut', ...NAMES };
const MARK: Record<Act, MiniMark> = {
  climb: 'up',
  cut: 'cross',
  crane: 'star',
  octopus: 'flower',
  hawk: 'down',
  turtle: 'ring',
};
const MENU: Partial<Record<Act, string>> = {
  cut: 'Cut: take down a kite',
  hawk: 'Hawk: take down a kite',
  turtle: 'Turtle: climb 1, peek',
};
const DOES: Record<Act, string> = {
  climb: 'climb 1',
  cut: 'bring down a kite and drop to 0',
  crane: `climb ${SOAR}`,
  octopus: `take up to ${SNATCH} height`,
  hawk: `drop ${DIVE} to bring down a kite`,
  turtle: 'climb 1 and peek at a kite',
};
const an = (k: Kite) => `${k === 'octopus' ? 'an' : 'a'} ${NAMES[k]}`;
const kites = (n: number) => `${n} kite${n === 1 ? '' : 's'}`;
const face = (k: Kite): MiniFace => ({
  label: NAMES[k],
  mark: MARK[k],
  a11y: { label: NAMES[k], thing: k },
});
const holderOf = (r: Turn) => (r.block ? r.judge! : r.by);
const claimed = (r: Turn) => r.block ?? (r.act as Kite);

function deed(r: Turn, past: boolean) {
  const who = `{${r.by}}`;
  const at = r.target === null ? '' : ` on {${r.target}}`;
  if (r.act === 'climb') return `${who} climbed`;
  if (r.act === 'cut') return `${who} cut {${r.target}'s} string`;
  return `${who} ${past ? 'claimed' : `{${r.by}:claim|claims}`} ${an(r.act)}${at}`;
}

function outcome(r: Turn) {
  if (r.caller !== null)
    return r.proved
      ? `{${holderOf(r)}} had ${an(claimed(r))}`
      : `{${holderOf(r)}} bluffed ${an(claimed(r))}`;
  if (r.block) return `{${r.judge}} blocked with ${an(r.block)}`;
  return '';
}

function news(r: Turn) {
  const lost = r.losses.map((l) => `{${l.seat}} lost ${an(l.kite)}`).join(', ');
  if (r.act === 'cut') return deed(r, true);
  const o = outcome(r);
  if (o) return lost ? `${o}. ${lost}` : o;
  return lost ? `${deed(r, true)}. ${lost}` : deed(r, true);
}

export default defineMini<View>({
  scored: true,
  accent: 'clay',
  watch: false,
  things: {
    climb: { icon: 'up', aliases: ['rise', 'gain height'], about: ["can't be challenged"] },
    cut: {
      icon: 'attack',
      aliases: ['cut the string', 'take down'],
      about: ["can't be challenged"],
    },
    crane: { icon: 'up', aliases: ['soar', 'climb three'], about: [`climbs ${SOAR}`] },
    octopus: {
      icon: 'swap',
      aliases: ['steal', 'snatch'],
      about: [`takes up to ${SNATCH} height`, 'blocks an Octopus'],
    },
    hawk: {
      icon: 'attack',
      aliases: ['strike', 'dive'],
      about: [`drops ${DIVE} to bring down a kite`],
    },
    turtle: {
      icon: 'choose',
      aliases: ['peek', 'spy'],
      about: ['climbs 1 and peeks', 'blocks a Hawk'],
    },
    allow: { icon: 'yes', aliases: ['accept', 'let it go', 'believe'] },
    challenge: { icon: 'challenge', aliases: ['call the bluff', 'doubt', 'liar'] },
    block: { icon: 'defend', aliases: ['stop it', 'counter'] },
    lose: { icon: 'discard', aliases: ['lose', 'drop', 'sacrifice'] },
  },
  view(v, { me, myTurn, result, watching }) {
    const n = v.flyers.length;
    const heights = v.flyers.map((f) => f.height);
    const hand = watching ? [] : (v.flyers[me].hand ?? []);
    const order = Array.from({ length: n }, (_, i) => (me + 1 + i) % n);
    const last: Turn | undefined = v.log[v.log.length - 1];
    const now = v.now;
    const lookout = judgeFor(v, me, null);
    const playing = !watching && hand.length > 0;

    const player = (s: number): MiniPlayer => {
      const f = v.flyers[s];
      const known = f.hand ?? f.seen;
      const acting = v.phase === 'answer' ? now?.judge : v.phase === 'lose' ? v.losing : v.turn;
      return {
        seat: s,
        out: !f.kites,
        on: !result && s === acting,
        tag: !f.kites
          ? 'Out'
          : f.seen.length && !f.hand
            ? `${f.height} · ${NAMES[f.seen[f.seen.length - 1]]}`
            : `Height ${f.height}`,
        a11y: {
          label: f.kites ? `{${s}}, height ${f.height}, ${kites(f.kites)}` : `{${s}}, out`,
          value: f.height,
          about: [
            known.length > 0 &&
              `${f.hand ? 'holds' : 'you saw'} ${known.map((k) => NAMES[k]).join(' and ')}`,
            f.lost.length > 0 && `lost ${f.lost.map((k) => NAMES[k]).join(' and ')}`,
            !result && playing && s === lookout && 'lookout, answers your Crane',
          ],
        },
      };
    };

    if (result)
      return {
        a11y: { label: `The game ended in round ${v.round}`, about: [last && news(last)] },
        parts: [
          {
            a11y: 'Flyers',
            table: {
              look: 'row',
              piles: [me, ...order.slice(0, -1)]
                .filter((s) => v.flyers[s].kites)
                .map((s) => ({
                  seat: s,
                  cards: (v.flyers[s].hand ?? []).map(face),
                  label: `Height ${heights[s]}`,
                  won: result.winners.includes(s),
                  a11y: `{${s}}, height ${heights[s]}`,
                })),
            },
          },
        ],
      };

    const rivals = order.filter((s) => s !== me || !playing);
    const shownRivals = rivals.filter((s) => v.flyers[s].kites);
    const roster: MiniPart = { a11y: 'Flyers', roster: { players: shownRivals.map(player) } };
    const stats: MiniStat[] = [];
    if (playing)
      stats.push({
        label: 'Your height',
        value: heights[me],
        of: TOP,
        a11y: {
          label: `Your height is ${heights[me]} of ${TOP}`,
          about: [`cut from height ${CUT_AT}`],
        },
      });
    else stats.push({ label: 'Round', value: v.round, of: ROUNDS });
    stats.push({
      label: 'Gust',
      value: v.gust,
      of: GUST,
      a11y: { label: `Gust ${v.gust}`, about: ['the next challenge winner climbs that much'] },
    });
    const bar: MiniPart = { optional: true, a11y: 'Sky', stats };
    const mine: MiniPart[] = playing
      ? [{ a11y: 'Your kites', hand: { cards: hand.map(face), most: 2 } }]
      : [];

    const parts: MiniPart[] = [];
    const moves: MiniMove[] = [];
    let prompt = last ? news(last) : '';
    const seenOf = (k: Kite) =>
      v.flyers.reduce(
        (c, f) => c + [...f.lost, ...(f.hand ?? f.seen)].filter((x) => x === k).length,
        0,
      );
    const copies = copiesFor(n);

    if (v.phase === 'act') {
      parts.push(bar, roster);
      if (myTurn) {
        const plays = legal(v, me);
        const must = forced(v, me);
        const say = (p: Play) => {
          const h = after(heights, p);
          const t = p.target;
          const verb =
            p.act === 'climb'
              ? 'Climb'
              : p.act === 'cut'
                ? `Cut {${t}'s} string`
                : t === null
                  ? `Claim ${an(p.act)}`
                  : `Claim ${an(p.act)} against {${t}}`;
          return {
            move: ['act', t === null ? { act: p.act } : { act: p.act, target: t }] as [string, any],
            a11y: {
              label: verb,
              thing: p.act,
              value: t === null ? h[me] : heights[t],
              about: [
                isKite(p.act) && (hand.includes(p.act) ? 'you hold it' : 'a bluff'),
                p.act === 'octopus'
                  ? `takes ${heights[t!] - h[t!]} height, you go to ${h[me]}`
                  : strikes(p.act)
                    ? `${v.flyers[t!].kites === 1 ? 'knocks them out' : 'brings down a kite'}, you drop to ${h[me]}`
                    : `you go to height ${h[me]}`,
                p.act === 'crane' && `{${lookout}} may challenge`,
                t !== null &&
                  v.flyers[t].seen.length > 0 &&
                  `you saw their ${v.flyers[t].seen.map((k) => NAMES[k]).join(' and ')}`,
              ],
            },
          };
        };
        if (must) {
          prompt = 'At the top. Choose a string to cut';
          for (const p of plays) moves.push({ ...say(p), to: `roster:${p.target}` });
        } else {
          // A menu needs two moves, so a rival open to one move is reached from its button.
          const lone = (p: Play) =>
            aimed(p.act) && plays.filter((q) => q.target === p.target).length === 1;
          const row = ACTS.filter((a) => !aimed(a) || plays.some((p) => p.act === a && lone(p)));
          const wide = row.length > 2;
          parts.push({
            a11y: 'Moves',
            choices: {
              cols: row.length,
              items: row.map((a) => {
                const gain = a === 'climb' ? '+1' : a === 'crane' ? `+${SOAR}` : 'Peek';
                return {
                  id: a,
                  label: LABEL[a],
                  ...(wide ? { sub: gain } : { mark: MARK[a], value: gain }),
                  on: isKite(a) && hand.includes(a),
                };
              }),
            },
          });
          for (const p of plays) {
            if (!aimed(p.act)) {
              moves.push({ ...say(p), to: `choices:${p.act}` });
              continue;
            }
            if (lone(p)) {
              moves.push({
                ...say(p),
                from: `choices:${p.act}`,
                to: `roster:${p.target}`,
                ask: 'Whose kite will you peek at?',
              });
              continue;
            }
            const bluff = isKite(p.act) && !hand.includes(p.act);
            const what =
              p.act === 'octopus'
                ? `Octopus: take ${Math.min(SNATCH, heights[p.target!])}`
                : MENU[p.act];
            moves.push({
              ...say(p),
              to: `roster:${p.target}`,
              label: bluff ? `${what} (bluff)` : what,
              mark: MARK[p.act],
            });
          }
          parts.push(...mine.map((m) => ({ ...m, optional: true })));
          prompt = last ? news(last) : wide ? 'Choose a move' : 'Climb, or pick a rival';
        }
      } else parts.push(...mine);
    } else if (now) {
      const k = now.act as Kite;
      const other = now.target ?? now.judge;
      const answering = myTurn && v.phase !== 'lose';
      const own: MiniPile = {
        seat: me,
        cards: hand.map(face),
        label: `Height ${heights[me]}`,
        a11y: `Your kites, height ${heights[me]}`,
      };
      const piles: MiniPile[] = [
        {
          seat: now.by,
          card: isKite(now.act) ? face(now.act) : { label: LABEL[now.act], mark: MARK[now.act] },
          label: isKite(now.act) ? 'Claims' : 'Moves',
          a11y: deed(now, false),
        },
      ];
      if (other !== null && (now.block || !answering))
        piles.push({
          seat: other,
          card: now.block ? face(now.block) : { back: true },
          label: now.block
            ? 'Blocks'
            : now.caller === other
              ? 'Challenges'
              : now.target === null
                ? 'Lookout'
                : 'Target',
          a11y: now.block
            ? `{${other}} {${other}:block|blocks} with ${an(now.block)}`
            : `{${other}}, height ${heights[other]}`,
        });
      if (answering) piles.push(own);
      const table: MiniPart = { a11y: 'The move on the table', table: { look: 'row', piles } };
      if (v.phase === 'lose') {
        const who = v.losing!;
        const why = outcome(now) || deed(now, true);
        prompt = `${why}. Give one up`;
        parts.push(table, ...mine);
        if (myTurn)
          hand.forEach((c, i) => {
            moves.push({
              to: `hand:${i}`,
              move: ['lose', c],
              a11y: {
                label: `Give up your ${NAMES[c]}`,
                thing: 'lose',
                about: [`keeps your ${NAMES[hand[1 - i]]}`],
              },
            });
          });
        else prompt = why.length < 28 ? `${why}. {${who}} must lose one` : why;
      } else {
        const blocked = v.phase === 'block';
        const claim = claimed(now);
        prompt = blocked
          ? `{${now.judge}} {${now.judge}:block|blocks} with ${an(claim)}`
          : deed(now, false);
        parts.push(table);
        if (!myTurn) parts.push(...mine);
        else {
          const b = blocked ? undefined : BLOCKS[k];
          const h = after(heights, now);
          const effect =
            now.act === 'crane'
              ? `they climb to ${h[now.by]}`
              : now.act === 'octopus'
                ? `you lose ${heights[me] - h[me]} height`
                : now.act === 'hawk'
                  ? hand.length === 1
                    ? 'you are out'
                    : 'you lose a kite'
                  : 'they peek at one of your kites';
          const opts: [Answer, MiniChoice, string, (string | false)[]][] = [
            [
              'allow',
              { id: 'allow', label: 'Allow' },
              blocked ? 'Allow the block' : `Allow the ${NAMES[k]}`,
              [blocked ? 'your move fails' : effect],
            ],
            [
              'challenge',
              { id: 'challenge', label: 'Challenge' },
              `Challenge the ${NAMES[claim]}`,
              [
                'whoever is wrong loses a kite',
                v.gust > 0 && `the winner climbs ${v.gust}`,
                `you can see ${seenOf(claim)} of ${copies} ${NAMES[claim]} kites`,
              ],
            ],
          ];
          if (b)
            opts.push([
              'block',
              {
                id: 'block',
                label: `Block with ${NAMES[b]}`,
                mark: MARK[b],
                sub: hand.includes(b) ? 'You hold it' : 'A bluff',
              },
              `Block with ${an(b)}`,
              [hand.includes(b) ? 'you hold it' : 'a bluff', `{${now.by}} may challenge`],
            ]);
          parts.push({
            a11y: 'Answer',
            choices: { cols: 2, items: opts.slice(0, 2).map((o) => o[1]) },
          });
          if (b) parts.push({ id: 'more', a11y: 'Block', choices: { items: [opts[2][1]] } });
          for (const [a, , label, about] of opts)
            moves.push({
              to: a === 'block' ? 'more:block' : `choices:${a}`,
              move: ['answer', a],
              a11y: { label, thing: a, about },
            });
        }
      }
    }

    return {
      private: playing ? true : undefined,
      prompt,
      a11y: {
        label: `Round ${v.round} of ${ROUNDS}, ${aloft(v).length} flyers left`,
        about: [
          playing && `you hold ${hand.map((k) => NAMES[k]).join(' and ')} at height ${heights[me]}`,
          now && isKite(now.act) && `${NAMES[now.act]}: ${DOES[now.act]}`,
          now && now.caller !== null && `{${now.caller}} challenged`,
          v.gust > 0 && `gust ${v.gust}`,
          !playing && !watching && 'you are out',
        ],
      },
      parts,
      moves,
    };
  },
});
