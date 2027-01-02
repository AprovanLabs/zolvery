import { defineMini, type MiniPart, miniCourse } from 'zolvery';
import {
  CASTLE,
  COURSE,
  faceName,
  KING,
  LAYOUT,
  race,
  recruits,
  type State,
  spareX,
  stride,
  X,
} from './race';

export default defineMini<State>({
  scored: true,
  accent: 'stone',
  things: {
    king: {
      label: 'king',
      about: ['never captured, only recruited'],
      aliases: ['king', 'monarch'],
    },
    recruit: {
      aliases: ['recruit', 'take the king', 'win the king', 'steal the king'],
      icon: 'swap',
    },
    wake: { aliases: ['wake', 'wake up', 'activate'], icon: 'up' },
    capture: {
      about: ['removes it for good'],
      aliases: ['capture', 'take', 'kill'],
      icon: 'attack',
    },
  },
  view(s, ctx) {
    const name = (sq: number) => `square ${COURSE.routes[ctx.me].indexOf(sq) + 1}`;
    const at = (o: number, k: number) => name(COURSE.squareAt(o, k));
    const view = miniCourse(race, s, ctx, {
      layout: LAYOUT,
      turn: ctx.me === 1 ? 2 : 0,
      verb: 'throw',
      words: { one: 'soldier', face: faceName },
      spot: (sq) => (sq === CASTLE ? { tint: 'accent', says: 'castle' } : undefined),
      cell(i, cell) {
        if (i === s.king)
          return {
            ...cell,
            piece: s.lord < 0 ? { art: 'king' } : { seat: s.lord, art: 'king' },
            a11y: {
              label: `${name(i)}, ${s.lord < 0 ? 'neutral king' : `{${s.lord}'s} king`}`,
              thing: 'king',
            },
          };
        const j = COURSE.on(s.at, i)[0];
        if (j === undefined) return undefined;
        const o = COURSE.owner(j);
        return {
          ...cell,
          piece: { seat: o, art: s.awake[j] ? 'soldier' : 'asleep' },
          a11y: `${name(i)}, {${o}'s} ${s.awake[j] ? 'soldier' : 'sleeping soldier'}`,
        };
      },
      tell(m) {
        const [a, b] = [at(m.owner, m.from), at(m.owner, m.to)];
        const short = `${COURSE.routes[ctx.me].indexOf(COURSE.squareAt(m.owner, m.from)) + 1} to ${COURSE.routes[ctx.me].indexOf(COURSE.squareAt(m.owner, m.to)) + 1}`;
        const hit = m.hit.length > 0;
        if (m.piece === KING)
          return {
            label: `Move king on ${a} to ${b}${hit ? ' and capture' : ''}`,
            short: `King ${short}`,
            mark: hit ? 'cross' : 'crown',
            thing: hit ? 'capture' : 'king',
          };
        if (recruits(s, m))
          return {
            label: `Recruit the king with soldier on ${a}`,
            short,
            mark: 'crown',
            thing: 'recruit',
            value: 1,
          };
        if (!s.awake[m.piece])
          return {
            label: `Wake soldier on ${a}${hit ? ' and capture' : ''}`,
            short: `Wake ${short}`,
            mark: hit ? 'cross' : 'up',
            thing: 'wake',
          };
        return { short, thing: hit ? 'capture' : undefined, about: [`uses ${faceName(m.by)}`] };
      },
      news: (m) => (s.royal === 1 ? `{${m.seat}} recruited the king.` : undefined),
      goal: [
        'capture every rival soldier to win',
        s.lord < 0 ? 'the king is neutral' : `{${s.lord}} {${s.lord}:have|has} the king`,
        'an X wakes a soldier',
      ],
    });

    const live = ctx.myTurn && !ctx.result && s.dice.length > 0;
    const shown = s.dice.length ? s.dice : (s.thrown?.dice ?? []);
    const spare = live ? spareX(s) : -1;
    const again = {
      move: ['rethrow'] as [string],
      a11y: { label: 'Throw the X again', icon: 'roll' as const, aliases: ['reroll', 'rethrow'] },
    };
    if (ctx.room === 'watch') {
      if (spare >= 0) view.moves.push({ ...again, to: 'menu', label: 'Throw X again' });
      return view;
    }
    const dice: MiniPart = {
      id: 'dice',
      a11y: 'Dice',
      choices: {
        look: 'chips',
        cols: 2,
        most: 2,
        items: shown.map((d, i) => ({
          label: i === spare ? 'X: throw again' : faceName(d),
          off: !s.dice.length || !!s.spent[i] || undefined,
          on: (s.dice.length > 0 && !s.spent[i]) || undefined,
          a11y: {
            label: `Die showing ${faceName(d)}${s.spent[i] ? ', played' : ''}`,
            value: stride(d),
            about: [d === X && 'wakes a soldier or moves one square'],
          },
        })),
      },
    };
    if (spare >= 0) view.moves.push({ ...again, to: `dice:${spare}` });
    const parts = view.parts.filter((p) => !('dice' in p));
    parts.splice(1, 0, dice);
    return { ...view, parts };
  },
});
