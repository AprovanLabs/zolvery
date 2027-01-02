import {
  defineMini,
  MINI_INPUT,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniView,
  type Move,
} from 'zolvery';
import type { Clue, RoundSeen, View } from './rules';

const W = 300;
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const fit = (t: string, room: number, most: number) =>
  Math.round(Math.min(most, room / (Math.max(1, t.length) * 0.58)) * 10) / 10;
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

interface Card {
  text: string;
  out?: boolean;
  about?: string;
}
const cardsOf = (clues: readonly Clue[]): Card[] =>
  [...clues.filter((c) => !c.out), ...clues.filter((c) => c.out)].map((c) => ({
    text: c.word,
    out: c.out,
    about: c.out ? `twin from {${c.seat}}, out` : `from {${c.seat}}`,
  }));

function told(r: RoundSeen) {
  if (r.got) return `{${r.guesser}} got ${r.word}`;
  if (r.guess) return `{${r.guesser}} guessed ${r.guess}. It was ${r.word}`;
  if (r.clues.length && r.clues.every((c) => c.out))
    return `Every clue had a twin. It was ${r.word}`;
  return `{${r.guesser}} passed. It was ${r.word}`;
}

/** A heading over rows of clue cards. */
function board(
  head: { small: string; big: string; fill?: MiniPaint } | null,
  cards: Card[],
  a11y: string,
  rows: number,
) {
  const shapes: MiniShape[] = [];
  const spots: MiniSpot[] = [];
  const top = head ? 58 : 0;
  if (head) {
    shapes.push({ rect: [0, 0, W, 52, 10], fill: head.fill ?? 'tint' });
    shapes.push({ text: head.small, at: [W / 2, 12], size: 11 });
    shapes.push({ text: head.big, at: [W / 2, 33], size: fit(head.big, W - 20, 24) });
    spots.push({
      r: [0, 0, W, 52],
      label: cut(head.big, 48),
      a11y: cut(`${head.small}: ${head.big}`, 80),
    });
  }
  const cols = cards.length > 4 ? 3 : 2;
  const lines = Math.max(rows, Math.ceil(cards.length / cols));
  const h = lines > 2 ? 24 : 30;
  const w = W / cols;
  cards.forEach((c, i) => {
    const x = (i % cols) * w + 3;
    const y = top + Math.floor(i / cols) * h + 2;
    const size = fit(c.text, w - 16, 15);
    shapes.push({ rect: [x, y, w - 6, h - 4, 7], fill: 'soft' });
    shapes.push({
      text: c.text,
      at: [x + w / 2 - 3, y + h / 2 - 2],
      size,
      fill: c.out ? 'muted' : 'ink',
    });
    if (c.out) {
      const half = Math.min(w / 2 - 8, c.text.length * size * 0.28);
      const mid = x + w / 2 - 3;
      shapes.push({
        path: [mid - half, y + h / 2 - 2, mid + half, y + h / 2 - 2],
        line: 'bad',
        width: 2,
      });
    }
    spots.push({
      r: [x, y, w - 6, h - 4],
      label: cut(c.text, 48),
      a11y: { label: c.text, about: [c.about] },
    });
  });
  return {
    a11y,
    scene: {
      width: W,
      height: Math.max(76, top + lines * h),
      accent: 'sea' as const,
      shapes,
      spots,
    },
  };
}

export default defineMini<View>({
  accent: 'sea',
  players: 4,
  watch: false,
  view(v, { me, myTurn, result, watching }) {
    const done = v.rounds.length;
    const score = v.rounds.filter((r) => r.got).length;
    const last: RoundSeen | undefined = v.rounds[done - 1];
    const news: { move: Move; says: string }[] = [];
    if (last && last.guesser === me && !watching) {
      const says = last.got ? `Correct! ${cap(last.word)}` : `Missed. It was ${last.word}`;
      news.push({ move: ['guess', last.guess], says });
    }
    const base = { score: `${score}/${v.goal}`, news };
    const standing = `${score} of ${v.goal} points`;
    const round = `round ${Math.min(done + 1, v.total)} of ${v.total}`;
    const before = last && `last round: ${told(last)}`.slice(0, 100);

    if (result || v.phase === 'over') {
      const cards = v.rounds.map((r) => ({
        text: cap(r.word),
        out: !r.got,
        about: r.got ? 'guessed' : 'missed',
      }));
      return {
        ...base,
        prompt: `${standing}`,
        a11y: `The team scored ${standing}`,
        parts: [board({ small: 'Team score', big: `${score} / ${v.total}` }, cards, 'Rounds', 2)],
      };
    }

    const writing = v.phase === 'write' || v.phase === 'rewrite';
    const waiting = v.writers.filter((s) => !v.ready[s]).length;
    const keys = { a11y: 'Letters', keys: { layout: 'letters' as const } };
    const view = (x: MiniView): MiniView => ({ ...base, ...x });

    if (watching)
      return view({
        prompt: writing ? `{${v.guesser}} waits for clues` : `{${v.guesser}} is guessing`,
        a11y: `${cap(round)}, ${standing}`,
        parts: [board({ small: cap(round), big: '?' }, [], 'Secret word', 0)],
      });

    if (me === v.guesser) {
      if (writing)
        return view({
          prompt: v.phase === 'write' ? 'Your clues are coming' : 'Twins! Hold on',
          a11y: {
            label: `Your turn to guess. Waiting for ${many(waiting, 'clue')}`,
            about: [round, before],
          },
          parts: [board({ small: 'Your turn to guess', big: '?' }, [], 'Clues', 0)],
        });
      const list = v.shown.join(', ');
      return view({
        prompt: v.out ? `${many(v.out, 'twin')} out. One guess` : 'What is the word?',
        a11y: {
          label: cut(`Your one guess. Clues: ${list}`, 200),
          about: [round, v.out > 0 && `${many(v.out, 'matching clue')} went out`],
        },
        parts: [
          board(
            null,
            v.shown.map((text) => ({ text })),
            'Your clues',
            2,
          ),
          keys,
        ],
        moves: [
          {
            enter: {
              length: 14,
              min: 2,
              as: 'lower',
              move: ['guess', MINI_INPUT],
              label: 'Guess',
              a11y: { label: 'Guess the word', icon: 'word', about: [cut(`clues: ${list}`, 100)] },
            },
          },
          {
            to: 'menu',
            label: 'Pass',
            move: ['guess', null],
            a11y: {
              label: 'Pass',
              icon: 'pass',
              about: ['gives up this round'],
              caution: 'Gives up this round',
            },
          },
        ],
      });
    }

    const word = v.word ?? '?';
    const head = { small: 'Secret word', big: cap(word) };
    const cards = cardsOf(v.clues);
    if (writing && myTurn) {
      const again = v.phase === 'rewrite';
      return view({
        private: true,
        prompt: again ? 'Twins! Write another clue' : `Write a clue for {${v.guesser}}`,
        a11y: {
          label: `Secret word: ${word}. Write a one-word clue for {${v.guesser}}`,
          about: [
            round,
            'matching clues cancel out',
            again && cut(`already written: ${v.clues.map((c) => c.word).join(', ')}`, 100),
            !again && before,
          ],
        },
        parts: [board(head, cards, 'Clues', again ? 1 : 0), keys],
        moves: [
          {
            enter: {
              length: 16,
              min: 2,
              as: 'lower',
              move: ['clue', MINI_INPUT],
              label: 'Send',
              a11y: { label: `Give a clue for ${word}`, icon: 'word' },
            },
          },
        ],
      });
    }
    if (v.mine) cards.unshift({ text: v.mine, about: 'your clue' });
    return view({
      private: true,
      prompt: writing ? `Waiting for ${many(waiting, 'clue')}` : `{${v.guesser}} is guessing`,
      a11y: { label: `Secret word: ${word}`, about: [round, !!v.mine && `your clue: ${v.mine}`] },
      parts: [board(head, cards, 'Clues', 1)],
    });
  },
});
