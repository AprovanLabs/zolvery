import {
  defineMini,
  type MiniFace,
  type MiniGroupItem,
  type MiniMove,
  type MiniPart,
  type MiniPile,
  type MiniStat,
  miniGrid,
} from 'zolvery';
import {
  CARDS,
  CLASHES,
  type Clash,
  carried,
  type Fought,
  handOf,
  KING,
  type Lineup,
  leader,
  prizeAt,
  prizesIn,
  ROUNDS,
  roundOf,
  SQUIRE,
  shown,
  spareUsed,
  stake,
  TOTAL,
  top,
  type View,
} from './rules';

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const face = (c: number): MiniFace =>
  c === KING
    ? { label: '10', mark: 'crown', a11y: { label: '10, the King', thing: 'king' } }
    : c === SQUIRE
      ? { label: '1', sub: 'squire', a11y: { label: '1, the Squire', thing: 'squire' } }
      : { label: `${c}` };
const plain = (c: number) =>
  c === KING ? '10, the King' : c === SQUIRE ? '1, the Squire' : `${c}`;
const upset = (c: Clash) =>
  c.spares[0] === null &&
  c.spares[1] === null &&
  c.cards.includes(SQUIRE) &&
  c.cards.includes(KING);
const roundWorth = (prizes: number[], r: number) => prizesIn(prizes, r).reduce((a, b) => a + b, 0);

function news(f: Fought, k: number) {
  if (f.winner === null)
    return k === TOTAL - 1
      ? 'Tie. Nobody scores'
      : `Tie. ${pts(f.points)} ${f.points === 1 ? 'carries' : 'carry'} over`;
  return `${upset(f) ? 'Squire topples King! ' : ''}{${f.winner}} won ${f.points}`;
}
const told = (f: Fought) =>
  `{0} ${top(f, 0)} against {1} ${top(f, 1)}, ${f.winner === null ? 'a tie' : `{${f.winner}} won ${pts(f.points)}`}`;

export default defineMini<View>({
  watch: 4,
  scored: true,
  accent: 'lilac',
  things: {
    squire: { about: ['beats the 10'], aliases: ['squire'] },
    king: { about: ['loses to the 1'], aliases: ['king'] },
    spare: { icon: 'attack', aliases: ['use spare', 'spare lance', 'send it in', 'swap in'] },
    keep: { icon: 'keep', aliases: ['save it', 'hold', 'let it go', 'no'] },
    plan: { icon: 'yes', aliases: ['start', 'ready', 'keep this lineup', 'lock it in'] },
    shuffle: { icon: 'roll', aliases: ['shuffle', 'next lineup', 'another lineup', 'new lineup'] },
  },
  view(v, { me, myTurn, result, watching, room, draft }) {
    const them = 1 - me;
    const small = room === 'watch';
    const mine = watching ? null : v.mine;
    const lineup = mine?.lineup ?? null;
    const worths = v.prizes.map((_, r) => roundWorth(v.prizes, r));
    const rounds = `rounds are worth ${worths.join(', ')} points`;

    if (!v.started) {
      if (mine && !lineup && myTurn) {
        const seen = new Set<string>();
        const drafts = mine.drafts.filter((l) => {
          const key = JSON.stringify(l);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const say = (l: Lineup) => l.rounds.map((r) => r.join(' ')).join(' / ');
        const facts = (l: Lineup) => [
          ...l.rounds.map((r, k) => `round ${k + 1}: ${r.join(', ')}`),
          `spare ${l.spare}`,
        ];
        const moves: MiniMove[] = drafts.map((l, i) => ({
          to: `choices:p${i}`,
          move: ['arrange', { rounds: l.rounds, spare: l.spare }],
          a11y: {
            label: `Start with ${say(l)}, spare ${l.spare}`,
            icon: 'choose',
            aliases: [`lineup ${i + 1}`],
            value: l.spare,
            about: facts(l),
          },
        }));
        if (small)
          return {
            private: true,
            prompt: 'Pick a lineup',
            a11y: {
              label: 'Choose a lineup',
              about: [rounds, 'the spare can turn around one lost clash'],
            },
            parts: [
              {
                a11y: 'Lineups',
                choices: {
                  look: 'list',
                  items: drafts.slice(0, 3).map((l, i) => ({
                    id: `p${i}`,
                    label: say(l),
                    value: `S${l.spare}`,
                  })),
                },
              },
            ],
            moves: moves.slice(0, 3),
          };
        // The same draft the full game keeps.
        const flat = (l: Lineup) => [...l.rounds.flat(), l.spare];
        const all = mine.drafts;
        const sound =
          Array.isArray(draft?.cards) &&
          draft.cards.length === CARDS.length &&
          CARDS.every((c) => draft.cards.includes(c)) &&
          Number.isInteger(draft.at) &&
          draft.at >= 0 &&
          draft.at < Math.max(1, all.length);
        const at: number = sound ? draft.at : 0;
        const cards: number[] = sound ? draft.cards : all[0] ? flat(all[0]) : CARDS;
        const plan: Lineup = {
          rounds: worths.map((_, r) => cards.slice(r * CLASHES, (r + 1) * CLASHES)),
          spare: cards[TOTAL],
        };
        const next = (at + 1) % Math.max(1, all.length);
        const item = (c: number): MiniGroupItem => ({
          label: c,
          a11y: {
            label: plain(c),
            value: c,
            thing: c === KING ? 'king' : c === SQUIRE ? 'squire' : undefined,
          },
        });
        return {
          private: true,
          draft: { name: 'lineup', key: JSON.stringify(all[0] ?? null) },
          prompt: 'Swap any two cards, or start as you are',
          a11y: {
            label: `Plan your lineup. ${facts(plan).join('; ')}`,
            about: [rounds, 'the spare can turn around one lost clash'],
          },
          parts: [
            {
              a11y: 'Your lineup',
              groups: {
                groups: [
                  ...plan.rounds.map((r, k) => ({
                    label: `R${k + 1} · ${worths[k]}`,
                    items: r.map(item),
                    a11y: {
                      label: `round ${k + 1}`,
                      about: [`clashes worth ${prizesIn(v.prizes, k).join(', ')}`],
                    },
                  })),
                  {
                    label: 'Spare',
                    items: [item(plan.spare)],
                    a11y: { label: 'the spare', about: ['can turn around one lost clash'] },
                  },
                ],
                move: [
                  'arrange',
                  { rounds: plan.rounds.map((_, k) => `$mini.${k}`), spare: `$mini.${ROUNDS}.0` },
                ],
                draft: {
                  at,
                  cards: [
                    ...plan.rounds.flatMap((r, k) => r.map((_, j) => `$mini.${k}.${j}`)),
                    `$mini.${ROUNDS}.0`,
                  ],
                },
                label: 'Start',
                does: { label: 'Start with this lineup', thing: 'plan', about: facts(plan) },
              },
            },
          ],
          moves:
            all.length > 1
              ? [
                  {
                    to: 'menu',
                    label: 'Shuffle',
                    ask: 'Choose one',
                    draft: { at: next, cards: flat(all[next]) },
                    a11y: { label: 'Shuffle the lineup', thing: 'shuffle' },
                  },
                ]
              : [],
        };
      }
      return {
        private: lineup ? true : undefined,
        prompt: lineup ? 'Lineup locked' : 'Planning lineups',
        a11y: {
          label: lineup ? 'Your lineup is locked' : 'Both players are planning',
          about: [rounds],
        },
        parts: [
          lineup && !small
            ? {
                a11y: 'Your lineup',
                table: {
                  look: 'rows',
                  piles: [
                    ...lineup.rounds.map((r, k) => ({
                      value: worths[k],
                      label: `Round ${k + 1}`,
                      cards: r.map(face),
                      a11y: `Round ${k + 1}, worth ${pts(worths[k])}`,
                    })),
                    { label: 'Spare', cards: [{ label: `${lineup.spare}` }], a11y: 'Your spare' },
                  ],
                },
              }
            : {
                a11y: 'Points in each round',
                stats: worths.map((w, r) => ({
                  label: `R${r + 1}`,
                  value: w,
                  a11y: `Round ${r + 1} worth ${w}`,
                })),
              },
        ],
      };
    }

    const n = v.fought.length;
    const track: MiniPart = {
      optional: true,
      a11y: 'Clashes',
      ...miniGrid(
        1,
        TOTAL,
        (k) => {
          const f = v.fought[k];
          const w = f?.winner ?? null;
          return {
            text: f && w === null ? '=' : `${prizeAt(v.prizes, k)}`,
            tint: w !== null ? w : k === n && !result ? 'hold' : undefined,
            faint: !!f && w === null,
            a11y: `Clash ${k + 1}, ${f ? told(f) : `worth ${pts(prizeAt(v.prizes, k))}`}`,
          };
        },
        { look: 'tiles', regions: Array.from({ length: TOTAL }, (_, k) => roundOf(k)) },
      ),
    };
    const side = (c: Clash, s: number, won: boolean, extra?: string): MiniPile => {
      const sp = c.spares[s];
      return {
        seat: s,
        card: sp === null ? face(c.cards[s]) : { label: `${sp}`, sub: 'spare', tone: 'accent' },
        won,
        label: extra,
        a11y:
          sp === null
            ? `{${s}} played ${plain(c.cards[s])}`
            : `{${s}} sent in spare ${sp} for ${c.cards[s]}`,
      };
    };

    if (result) {
      const last: Fought | undefined = v.fought[n - 1];
      return {
        prompt:
          last && last.winner === null && n === TOTAL ? 'The last clash was a tie' : undefined,
        a11y: {
          label: `${n} of ${TOTAL} clashes fought`,
          about: [last && `last clash, ${told(last)}`],
        },
        parts: small
          ? [
              {
                a11y: 'Points by round',
                stats: v.prizes.map((_, r) => {
                  const got = [0, 0];
                  for (const f of v.fought.slice(r * CLASHES, r * CLASHES + CLASHES))
                    if (f.winner !== null) got[f.winner] += f.points;
                  return {
                    label: `R${r + 1}`,
                    value: `${got[me]}–${got[them]}`,
                    a11y: `Round ${r + 1}: {${me}} ${got[me]}, {${them}} ${got[them]}`,
                  };
                }),
              },
            ]
          : [
              {
                a11y: 'Every clash',
                ...miniGrid(
                  3,
                  TOTAL,
                  (_, r, k) => {
                    const f = v.fought[k];
                    if (r === 1)
                      return {
                        text: !f
                          ? `${prizeAt(v.prizes, k)}`
                          : f.winner === null
                            ? '='
                            : `${f.points}`,
                        tint: f && f.winner !== null ? f.winner : undefined,
                        faint: !f || f.winner === null,
                        a11y: `Clash ${k + 1}, ${f ? told(f) : 'not played'}`,
                      };
                    const s = r === 0 ? them : me;
                    if (!f) return null;
                    return {
                      text: `${top(f, s)}`,
                      tint: f.spares[s] !== null ? 'accent' : undefined,
                      a11y: `{${s}} played ${f.spares[s] !== null ? 'spare ' : ''}${top(f, s)}`,
                    };
                  },
                  {
                    look: 'tiles',
                    wide: 0.8,
                    clues: watching ? undefined : { left: ['Them', 'Pts', 'You'] },
                    regions: Array.from({ length: 3 * TOTAL }, (_, i) => roundOf(i % TOTAL)),
                  },
                ),
              },
            ],
      };
    }

    const at = stake(v.prizes, v.fought);
    const extra = carried(v.fought);
    const r = roundOf(n);
    const seen: Clash[] = v.open ? [...v.fought, v.open] : v.fought;
    const used = spareUsed(seen, me);
    const theirUsed = spareUsed(seen, them);
    const gone = shown(seen, them);
    const unseen = CARDS.filter((c) => !gone.includes(c));
    const facts = [
      extra > 0 && `${pts(extra)} carried over`,
      lineup && (used ? 'your spare is used' : `your spare is ${lineup.spare}`),
      theirUsed ? `{${them}'s} spare is used` : `{${them}} still {${them}:have|has} a spare`,
      lineup && `{${them}'s} unseen cards: ${unseen.join(', ')}`,
    ];
    const where = `Round ${r + 1} of ${ROUNDS}, clash ${(n % CLASHES) + 1}, worth ${pts(at)}`;
    const prize = (value: number | string, label: string): MiniPile => ({
      id: 'prize',
      card: { label: `${value}`, mark: 'coin', tone: 'quiet' },
      label,
      a11y: `${pts(at)} at stake`,
    });

    const hand = lineup ? handOf(lineup, v.fought, me) : [];
    const info: MiniStat[] = [];
    if (lineup) {
      info.push({
        label: 'Spare',
        value: used ? 'used' : lineup.spare,
        a11y: used ? 'Your spare is used' : `Your spare is ${lineup.spare}`,
      });
      info.push({
        label: 'Their spare',
        mark: theirUsed ? 'cross' : 'check',
        a11y: theirUsed ? 'Their spare is used' : 'They still have a spare',
      });
    }
    const status: MiniPart[] =
      info.length && !small ? [{ optional: true, a11y: 'Spares', stats: info }] : [];

    if (v.open) {
      const c = v.open;
      const lead = leader(c);
      const parts: MiniPart[] = [
        track,
        {
          a11y: 'Clash',
          table: {
            look: 'row',
            piles: [side(c, me, lead === me), prize(at, 'at stake'), side(c, them, lead === them)],
          },
        },
      ];
      const moves: MiniMove[] = [];
      let prompt = watching
        ? 'Deciding on a spare'
        : mine?.answer != null
          ? 'Waiting for their answer'
          : `{${them}} {${them}:are|is} weighing a spare`;
      if (myTurn && lineup) {
        const theirs = top(c, them);
        const sp = lineup.spare;
        const final = n === TOTAL - 1;
        const answer = !theirUsed && (lead !== null || v.asking.length > 1);
        parts.push({
          a11y: 'Your spare',
          choices: {
            cols: 2,
            items: [
              { id: 'spare', label: small ? `Use ${sp}` : `Use spare ${sp}`, main: true },
              { id: 'keep', label: final ? 'Let it go' : small ? 'Keep' : 'Keep it' },
            ],
          },
        });
        moves.push(
          {
            to: 'choices:spare',
            move: ['spare', true],
            a11y: {
              label: `Use your spare ${sp}`,
              thing: 'spare',
              value: at,
              about: [
                `beats their ${theirs} for ${pts(at)}`,
                'uses your only spare',
                answer && 'they may answer with their spare',
              ],
            },
          },
          {
            to: 'choices:keep',
            move: ['spare', false],
            a11y: {
              label: final ? 'Let this clash go' : 'Keep your spare',
              thing: 'keep',
              about: [
                lead === null
                  ? `${pts(at)} ${final ? 'go unscored' : 'carry over'}`
                  : `they win ${pts(at)}`,
              ],
            },
          },
        );
        prompt = small ? `Use spare to win ${at}?` : `Use your spare to win ${pts(at)}?`;
      } else parts.push(...status);
      return {
        private: myTurn ? true : undefined,
        prompt,
        a11y: { label: where, about: facts },
        parts,
        moves,
      };
    }

    const last: Fought | undefined = v.fought[n - 1];
    const pick = mine?.pick ?? null;
    const showing = !!last && pick === null;
    const piles: MiniPile[] = showing
      ? [
          side(last, me, last.winner === me, last.winner === me ? `+${last.points}` : undefined),
          prize(at, 'next'),
          side(
            last,
            them,
            last.winner === them,
            last.winner === them ? `+${last.points}` : undefined,
          ),
        ]
      : [
          pick !== null
            ? { seat: me, card: face(pick), a11y: `You played ${plain(pick)}` }
            : {
                seat: me,
                card: v.ready[me] ? { back: true } : null,
                a11y: v.ready[me] ? `{${me}} chose` : `{${me}} {${me}:are|is} choosing`,
              },
          prize(at, 'at stake'),
          {
            seat: them,
            card: v.ready[them] ? { back: true } : null,
            a11y: v.ready[them] ? `{${them}} chose` : `{${them}} {${them}:are|is} choosing`,
          },
        ];
    const left = hand.filter((c) => c !== pick);
    const parts: MiniPart[] = [
      track,
      { a11y: showing ? 'Last clash' : 'Clash', table: { look: 'row', piles } },
    ];
    if (lineup && left.length)
      parts.push({ a11y: 'Your cards this round', hand: { cards: left.map(face), most: CLASHES } });
    parts.push(...status);
    const moves: MiniMove[] = myTurn
      ? left.map((c, i) => {
          const rest = left.filter((x) => x !== c);
          return {
            to: `hand:${i}`,
            move: ['play', c] as [string, number],
            a11y: {
              label: `Play ${plain(c)}`,
              icon: 'card' as const,
              thing: c === KING ? 'king' : c === SQUIRE ? 'squire' : undefined,
              about: [
                `for ${pts(at)}`,
                rest.length === 1
                  ? `leaves ${rest[0]} for the last clash, worth ${prizeAt(v.prizes, n + 1)}`
                  : `keeps ${rest.join(' and ')} for later clashes`,
              ],
            },
          };
        })
      : [];
    const said = last ? news(last, n - 1) : '';
    return {
      private: lineup ? true : undefined,
      prompt: myTurn
        ? said
          ? small || said.length > 22
            ? said
            : `${said}. Play for ${at}`
          : `Play a card for ${pts(at)}`
        : pick !== null
          ? `You played ${pick}`
          : said,
      a11y: { label: where, about: [last && `last clash, ${told(last)}`, ...facts] },
      parts,
      moves,
    };
  },
});
