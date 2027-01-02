import {
  defineMini,
  type MiniFace,
  type MiniMove,
  type MiniPart,
  miniBouts,
  miniButton,
  miniShed,
} from 'zolvery';
import * as r from './rules';

const low = (c: r.Piece) => r.NAME[c].toLowerCase();
const face = (c: r.Piece): MiniFace => ({
  art: r.ART[c],
  label: r.NAME[c],
  sub: `${r.VALUE[c]}`,
  a11y: { label: r.NAME[c], thing: r.ART[c], value: r.VALUE[c] },
});
const name = (c: r.Piece) => `a ${low(c)}`;

const ALIASES: Partial<Record<r.Piece, string[]>> = {
  P: ['fu', 'foot soldier'],
  L: ['spear'],
  N: ['horse'],
  S: ['silver general'],
  G: ['gold general'],
  R: ['castle', 'chariot'],
};

export default defineMini<r.View>({
  accent: 'sand',
  watch: false,
  scored: true,
  settings: { target: '0' },
  things: {
    ...Object.fromEntries(
      r.KINDS.map((k) => [
        r.ART[k],
        {
          aliases: ALIASES[k],
          about: [
            `${r.VALUE[k]} points`,
            k === 'K' && 'matches any piece but a lance or pawn',
            (k === 'L' || k === 'P') && "a king can't match it",
          ],
        },
      ]),
    ),
    pass: { icon: 'pass', aliases: ['skip', 'let it go'] },
  },
  view(v, ctx) {
    const { me, myTurn, result, watching, room } = ctx;
    const small = room === 'watch';
    const us = r.side(me);
    const mate = r.mateOf(me);
    const live = myTurn && !result;
    const sides = r.SEATS.map((seat) => ({
      seat,
      a11y: {
        about: [
          !watching && seat === mate && 'your partner',
          !watching && r.side(seat) !== us && 'opponent',
          v.phase === 'play' && `${v.left[seat]} pieces left`,
        ],
      },
    }));
    const single = !v.target && !v.scored;
    const score = {
      sides,
      scores: single ? v.left : r.SEATS.map((i) => v.scores[r.side(i)]),
      unit: single ? 'pieces' : 'points',
    };
    const goal = v.target ? `first team to ${v.target} wins` : 'a single hand';
    const partner = !watching && `{${mate}} is your partner`;

    if (v.scored) {
      const x = v.scored;
      const next = `Deal hand ${v.hand + 1}`;
      const go = miniButton(small ? 'Next hand' : next, ['next'], 'next', {
        label: next,
        icon: 'yes',
      });
      const parts: MiniPart[] = [
        {
          a11y: 'Pieces that scored',
          table: {
            look: 'row',
            piles: [
              {
                seat: x.winner,
                cards: x.pieces.map(face),
                won: true,
                a11y: `{${x.winner}} scored ${x.points}. ${r.how(x)}`,
              },
            ],
          },
        },
      ];
      if (!small)
        parts.push({
          id: 'left',
          optional: true,
          a11y: 'Pieces left over',
          table: {
            look: 'rows',
            piles: r.SEATS.filter((i) => x.hands[i].length).map((i) => ({
              seat: i,
              cards: r.sorted(x.hands[i]).map(face),
              a11y: `{${i}'s} ${x.hands[i].length} pieces left`,
            })),
          },
        });
      if (live) parts.push(go.part);
      return {
        ...score,
        prompt: `{${x.winner}} scored ${x.points}`,
        brief: `{${x.winner}} +${x.points}`,
        a11y: { label: `{${x.winner}} scored ${x.points} points`, about: [r.how(x), goal] },
        parts,
        moves: live ? go.moves : [],
      };
    }

    const cards = r.sorted(v.cards);
    const roster = miniShed(ctx, v.left, [], {
      unit: 'piece',
      turn: v.turn,
      about: (s) => (!watching && s === mate ? 'your partner' : v.passed.includes(s) && 'passed'),
    });

    if (v.phase === 'ask') {
      const holder = r.mateOf(v.turn);
      const parts: MiniPart[] = [
        {
          a11y: 'Five pawns shown',
          table: {
            look: 'row',
            piles: [
              { seat: holder, card: face('P'), count: 5, a11y: `{${holder}} has five pawns` },
            ],
          },
        },
      ];
      const moves: MiniMove[] = [];
      if (live) {
        parts.push({
          id: 'act',
          choices: {
            cols: 2,
            items: [
              { id: 'keep', label: 'Play on', main: true },
              { id: 'again', label: 'Redeal' },
            ],
          },
        });
        moves.push(
          { to: 'act:keep', move: ['keep', true], a11y: { label: 'Play this hand', icon: 'yes' } },
          {
            to: 'act:again',
            move: ['keep', false],
            a11y: { label: 'Deal a new hand', icon: 'swap', caution: false as const },
          },
        );
      }
      if (!watching && !small)
        parts.push({ a11y: 'Your hand', hand: { cards: cards.map(face), most: r.HAND } });
      return {
        ...score,
        prompt: live
          ? 'Partner has five pawns. Play on?'
          : `{${v.turn}} {${v.turn}:are|is} deciding`,
        brief: live ? 'Play on?' : 'Deciding',
        a11y: {
          label: `{${holder}} {${holder}:were|was} dealt five pawns`,
          about: [`{${v.turn}} {${v.turn}:decide|decides} whether to play or redeal`, goal],
        },
        parts,
        moves,
      };
    }

    const f = r.facing(v, v.turn);
    const shown = r.kingShown(v.pairs);
    const firsts = live ? r.firsts(cards, f) : [];
    const only = f && firsts.length === 1 ? firsts[0] : null;
    const most = small ? 2 : 4;
    const recent = v.pairs.slice(-most);
    const closing = cards.length === 2;
    const t = miniBouts(ctx, {
      hand: cards,
      bouts: recent.map(r.boutOf),
      reply: true,
      tags: true,
      most,
      holds: r.HAND,
      mark: (i) => i === recent.length - 1,
      face,
      name,
      label: 'Latest plays',
      lead: f ? 'Match with' : 'Hide',
      attack: only
        ? (c) => (r.attacks(cards, only, f, shown).includes(c) ? ['play', [only, c]] : null)
        : undefined,
      verb: only ? `Match with ${name(only)}, then attack with` : undefined,
      follow: only
        ? undefined
        : (a, b) =>
            firsts.includes(a) && r.attacks(cards, a, f, shown).includes(b)
              ? ['play', [a, b]]
              : null,
      about: (c) => [
        closing && only
          ? `wins the hand for ${r.worth(only, c, false)} points`
          : `worth ${r.VALUE[c]} points`,
      ],
    });
    const moves: MiniMove[] = small && !only ? [] : t.moves.slice();
    const parts: MiniPart[] = small && live ? t.parts.slice(1) : [roster, ...t.parts];
    if (small && !only)
      for (const a of firsts) {
        const list = r.attacks(cards, a, f, shown);
        for (const b of list)
          moves.push({
            to: `hand:${cards.indexOf(a)}`,
            ...(list.length > 1 ? { label: r.NAME[b], art: r.ART[b], ask: 'Attack with' } : {}),
            move: ['play', [a, b]],
            a11y: {
              label: `${f ? 'Match with' : 'Hide'} ${name(a)}, then attack with ${name(b)}`,
              icon: 'attack',
              about: [closing && `wins the hand for ${r.worth(a, b, !f)} points`],
            },
          });
      }
    if (!watching && !result) {
      parts.push({
        id: 'act',
        choices: { most: 1, items: [{ id: 'pass', label: 'Pass' }] },
      });
      const a11y = { label: 'Pass', thing: 'pass', caution: false as const };
      if (live && f)
        moves.push(
          firsts.length
            ? { to: 'act:pass', move: ['pass'], a11y }
            : { auto: ['pass'], to: 'act:pass', label: 'Pass', a11y },
        );
    }

    const last = v.pairs[v.pairs.length - 1];
    const friendly = !!last && last.seat === mate;
    let prompt = '';
    let brief = '';
    if (live) {
      if (!f) {
        prompt = v.pairs.length
          ? 'All passed. Hide a piece, then attack'
          : 'Hide a piece, then attack';
        brief = 'Hide, then attack';
      } else if (!firsts.length) {
        prompt = `Nothing matches the ${low(f)}`;
        brief = 'No match';
      } else if (only) {
        prompt = friendly
          ? 'Partner attacked. Pass or attack'
          : `You match the ${low(f)}. Attack or pass`;
        brief = 'Attack or pass';
      } else {
        prompt = friendly ? 'Partner attacked. Pass or match' : `Match the ${low(f)} or pass`;
        brief = `Match ${low(f)}?`;
      }
    } else if (last) {
      prompt = `{${last.seat}} attacked with ${name(last.attack)}`;
      brief = `${r.NAME[last.attack]} attack`;
    }
    return {
      ...score,
      prompt,
      brief: brief || undefined,
      a11y: {
        label: last
          ? `{${last.seat}} attacked with ${name(last.attack)}`
          : `Hand ${v.hand}. No pieces played yet`,
        about: [
          v.passed.length > 0 && `${v.passed.map((s) => `{${s}}`).join(', ')} passed`,
          partner,
          !watching && `your partner has ${v.left[mate]} pieces left`,
          v.fives.length > 0 &&
            `${v.fives.map((s) => `{${s}}`).join(' and ')} began with five pawns`,
          goal,
        ],
      },
      parts,
      moves,
    };
  },
});
