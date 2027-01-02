import {
  defineMini,
  findPlays,
  type MiniCrossPlay,
  type MiniMove,
  miniCrossPlays,
  miniGrid,
  miniHeld,
  miniIsAt,
  miniLettersAnswer,
  miniPlace,
  miniWordAnswer,
} from 'zolvery';
import {
  CLOVER,
  cloversIn,
  LONGEST,
  over,
  patch,
  pointsFor,
  roundOf,
  SHORTEST,
  type View,
} from './patch';
import { words } from './rules';

const g = patch.grid;
const up = (w: string) => w.toUpperCase();
const spaced = (w: string) => [...up(w)].join(' ');
const place = (i: number) => miniPlace(i, g.cols);
const points = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

export default defineMini<View>({
  voiceOnly: true,
  scored: true,
  accent: 'leaf',
  view(v, { myTurn, result, watching, draft }) {
    const { board, rack, last } = v;
    const mine = myTurn && !result && !watching && !over(v) && !!rack;
    const held = mine ? miniHeld(draft) : '';
    const laid = patch.words(board);
    const told = !last
      ? ''
      : last.word
        ? `{${last.seat}} played ${up(last.word)}${last.made > 1 ? ` and ${last.made - 1} more` : ''} for ${last.points}.`
        : `{${last.seat}} swapped letters.`;

    const moves: MiniMove[] = [];
    if (mine) {
      const swap = (letters: string) => ({
        move: ['swap', letters] as [string, string],
        a11y: {
          label:
            letters.length === rack.length ? 'Swap all your letters' : `Swap ${spaced(letters)}`,
          about: ['uses your turn'],
          icon: 'swap' as const,
          caution: 'Swapping uses your turn',
        },
      });
      const sample = findPlays(patch, board, rack, words.common, {
        accept: words,
        most: 1,
        nodes: 1500,
      })[0]?.words[0].word;
      moves.push(
        miniWordAnswer<MiniCrossPlay>({
          label: 'Play a word',
          about: ['three to seven letters that connect to the board'],
          hint: held ? `Say where ${up(held)} goes, like "down in column 5"` : undefined,
          min: SHORTEST,
          max: LONGEST,
          verbs: ['lay', 'place', 'build'],
          rows: g.rows,
          cols: g.cols,
          takes: ['way', 'through'],
          on: [...new Set(laid.map((w) => w.word))],
          hold: { draft },
          find(w) {
            if (!words.has(w)) return `${up(w)} isn't in the word list`;
            const all = miniCrossPlays(patch, board, rack, w, words);
            return all.length ? all : `${up(w)} doesn't fit anywhere with your letters`;
          },
          fits(p, w) {
            if (w.way && p.way !== w.way) return false;
            if (!p.cells.some((i) => miniIsAt(i, g.cols, w))) return false;
            if (!w.through) return true;
            return laid.some(
              (o) =>
                o.word === w.through &&
                o.cells.some(
                  (i) => p.cells.includes(i) || p.words.some((m) => m.cells.includes(i)),
                ),
            );
          },
          result(p, w, many) {
            const score = pointsFor(p, v.clovers);
            const c = cloversIn(p, v.clovers);
            const others = p.words.filter((m) => m.word !== w).map((m) => up(m.word));
            return {
              move: ['play', p.tiles],
              targets: p.cells,
              a11y: {
                label: `Play ${up(w)} ${p.way} from ${place(p.cells[0])} for ${score}`,
                ...(many
                  ? { aliases: [p.way, place(p.cells[0]), `${p.way} from ${place(p.cells[0])}`] }
                  : {}),
                about: [
                  points(score),
                  others.length > 0 && `also makes ${others.slice(0, 5).join(', ')}`,
                  c > 0 && `covers ${c === 1 ? 'a clover' : `${c} clovers`}`,
                ],
                icon: 'word',
              },
            };
          },
          sample,
        }),
        miniLettersAnswer({
          id: 'swap',
          label: 'Swap letters',
          rack,
          verbs: ['swap', 'trade', 'exchange', 'replace'],
          a11y: { about: ['uses your turn'] },
          result: swap,
        }),
        { to: 'menu', label: 'Swap all', ...swap(rack) },
      );
      if (held)
        moves.push({
          to: 'menu',
          label: 'Drop word',
          draft: {},
          quick: true,
          a11y: { label: `Drop ${up(held)}`, aliases: ['drop it', 'drop that'], icon: 'discard' },
        });
    }

    const onBoard = laid.map((w) => up(w.word));
    let shown = onBoard.join(', ');
    if (shown.length > 80) shown = `${shown.slice(0, 78).replace(/, [^,]*$/, '')}, and more`;
    return {
      prompt: mine
        ? held
          ? `Say where ${up(held)} goes`
          : `${told} Say a word to play`.trim()
        : told,
      a11y: {
        label: `Turn ${roundOf(v)} of ${v.each}.${rack ? ` Your letters: ${spaced(rack)}` : ''}`,
        about: [
          onBoard.length > 0 && `on the board: ${shown}`,
          `each clover covered adds ${CLOVER} points`,
        ],
      },
      parts: [
        {
          a11y: 'Clover patch',
          ...miniGrid(g.rows, g.cols, (i) => {
            if (!patch.open(i)) return { off: true };
            const l = up(patch.letter(board, i));
            if (l) return { text: l, a11y: `${place(i)}, ${l}` };
            return { a11y: `${place(i)}, ${v.clovers.includes(i) ? 'clover' : 'empty'}` };
          }),
        },
      ],
      moves,
      ...(mine ? { draft: { name: 'word' } } : {}),
      cues: { path: { cells: g.size, cols: g.cols } },
    };
  },
});
