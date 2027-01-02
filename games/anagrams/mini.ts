import {
  defineMini,
  MINI_INPUT,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  miniButton,
} from 'zolvery';
// Only types: the module itself loads the whole word list on every call.
import type { Claim, State } from './words';

const SHORTEST = 3;
const EACH = 4;
const POINTS = [0, 0, 0, 1, 2, 4, 7, 12];
const points = (w: string) => POINTS[w.length] ?? 0;
const up = (w: string) => w.toUpperCase();
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const told = (c: Claim) =>
  c.word ? `{${c.seat}} took ${up(c.word)} for ${points(c.word)}` : `{${c.seat}} passed`;

/** Both players' words this round, the player's own below. */
function board(claims: Claim[], me: number, rowH: number, open: boolean): MiniPart {
  const W = 300;
  const H = Math.max(76, rowH * 2);
  const top = (H - rowH * 2) / 2;
  const w = W / EACH;
  const shapes: MiniShape[] = [];
  const spots: MiniSpot[] = [];
  [1 - me, me].forEach((seat, r) => {
    const own = claims.filter((c) => c.seat === seat);
    for (let i = 0; i < EACH; i++) {
      const c = own[i];
      const x = i * w;
      const y = top + r * rowH;
      const box: [number, number, number, number] = [x + 3, y + 3, w - 6, rowH - 6];
      if (!c) {
        if (open) shapes.push({ rect: [...box, 9], fill: 'soft' });
        continue;
      }
      const cy = y + rowH / 2;
      shapes.push({
        rect: [...box, 9],
        fill: c.word ? seat : 'soft',
        line: c.word ? 'ink' : 'faint',
        width: c === claims[claims.length - 1] && open ? 3 : 1.5,
      });
      if (!c.word) shapes.push({ text: 'Pass', at: [x + w / 2, cy], size: 13, fill: 'muted' });
      else if (rowH > 50) {
        shapes.push({ text: up(c.word), at: [x + w / 2, cy - 9], size: 13.5 });
        shapes.push({ text: `+${points(c.word)}`, at: [x + w / 2, cy + 12], size: 14 });
      } else
        shapes.push({
          text: up(c.word),
          at: [x + w / 2, cy],
          size: c.word.length > 5 ? 12.5 : 14,
        });
      spots.push({
        r: box,
        label: c.word ? up(c.word) : 'Pass',
        a11y: c.word
          ? {
              label: `${c.word}, taken by {${seat}} for ${pts(points(c.word))}`,
              value: points(c.word),
            }
          : `{${seat}} passed`,
      });
    }
  });
  return {
    a11y: 'Words claimed this round',
    scene: { width: W, height: H, accent: 'stone', shapes, spots },
  };
}

export default defineMini<State>({
  scored: true,
  accent: 'stone',
  things: { pass: { icon: 'pass', about: ['scores nothing'] } },
  view(s, { me, myTurn, result, watching }) {
    const { rack, round, claims } = s;
    const them = 1 - me;
    const last: Claim | undefined = claims[claims.length - 1];
    const where = `Round ${round + 1} of ${s.sets.length}`;

    if (s.done || result) {
      const got = (seat: number) =>
        claims.reduce((n, c) => n + (c.seat === seat ? points(c.word) : 0), 0);
      const [a, b] = [got(me), got(them)];
      const lead = a > b ? me : them;
      const how = !s.done
        ? 'The game ended early'
        : a === b
          ? `Round ${round + 1} is tied`
          : `{${lead}} took round ${round + 1}, ${Math.max(a, b)} to ${Math.min(a, b)}`;
      const go = miniButton(`Start round ${round + 2}`, ['next'], 'next', {
        label: `Start round ${round + 2}`,
        about: ['brings seven new letters'],
      });
      return {
        prompt: how,
        a11y: {
          label: `${where} is over`,
          about: [`this round {${me}} scored ${a} and {${them}} scored ${b}`],
        },
        parts: [board(claims, me, 64, false), ...(myTurn && !result ? [go.part] : [])],
        moves: go.moves,
      };
    }

    const mine = claims.filter((c) => c.seat === me).length;
    const left = EACH - mine;
    const final = claims.length === EACH * 2 - 1;
    const words = claims.filter((c) => c.word).map((c) => c.word);
    const letters = [...up(rack)].join(' ');
    const parts: MiniPart[] = [board(claims, me, 38, true)];
    if (myTurn)
      parts.push(
        { a11y: 'Shared letters', keys: { layout: 'rack', cols: 7, keys: up(rack) } },
        {
          id: 'act',
          a11y: 'Actions',
          choices: {
            cols: 2,
            look: 'chips',
            items: [
              { id: 'pass', label: 'Pass' },
              { id: 'play', label: 'Play', main: true, a11y: 'Play the word' },
            ],
          },
        },
      );
    else
      parts.push({
        a11y: 'Shared letters',
        keys: { layout: 'rack', cols: 7, keys: up(rack), bare: true },
      });
    const ask = left === 1 ? 'Your last word' : 'Find a word';
    return {
      prompt: !myTurn
        ? last
          ? told(last)
          : where
        : last
          ? `${told(last)}. ${ask}`
          : `${where}. Find a word`,
      a11y: {
        label: `${where}. Letters ${letters}${watching ? '' : `. You have ${left} ${left === 1 ? 'turn' : 'turns'} left this round`}`,
        about: [
          words.length > 0 && `already taken: ${words.join(', ')}`,
          '3 to 7 letters score 1, 2, 4, 7, and 12 points',
          'every set hides a seven-letter word',
        ],
      },
      parts,
      moves: [
        {
          enter: {
            length: rack.length,
            min: SHORTEST,
            as: 'lower',
            move: ['play', MINI_INPUT],
            submit: 'act:play',
            label: POINTS.map((p) => (p ? `Play +${p}` : 'Play')),
            a11y: {
              label: 'Claim a word',
              about: [
                'three to seven letters',
                'each word can be claimed once',
                final && 'ends the round',
              ],
              icon: 'word',
            },
          },
        },
        {
          to: 'act:pass',
          move: ['pass'],
          a11y: {
            label: 'Pass this turn',
            thing: 'pass',
            about: [((last && !last.word) || final) && 'ends the round'],
          },
        },
      ],
    };
  },
});
