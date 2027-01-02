import { defineMini, type MiniCell, type MiniTap, miniGrid } from 'zolvery';
import {
  BOLT,
  lastChance,
  NEAR,
  type News,
  printAt,
  printDir,
  printsOf,
  REACH,
  ROUNDS,
  turnOf,
  type View,
  ways,
} from './rules';
import { g, ROCK, STREAM } from './terrain';

const GROUND = ['snow', 'rock', 'stream'];
const HEADING = ['up', 'right', 'down', 'left'] as const;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const prints = (n: number) => (n ? plural(n, 'print') : 'no prints');

export default defineMini<View>({
  scored: true,
  accent: 'sea',
  watch: false,
  things: {
    fox: { label: 'fox' },
    egg: { label: 'egg', icon: 'score' },
    go: { icon: 'move', aliases: ['sneak', 'walk'] },
  },
  view(v, { me, myTurn, result, watching }) {
    const seated = !watching && v.me >= 0;
    const flip = seated && me === 1;
    const seen = (i: number) => (flip ? g.size - 1 - i : i);
    const spot = (i: number) => `row ${g.row(seen(i)) + 1}, column ${g.col(seen(i)) + 1}`;
    const heading = (d: number) => HEADING[flip ? (d + 2) % 4 : d];
    const news = v.news;
    const chance = !v.over && lastChance(v);
    const from = seated ? v.at[me] : -1;
    const live = seated && myTurn && !v.over && !result;
    const reach = live ? ways(v.ground, from) : new Map<number, number[]>();

    const marks = new Map<number, { seat: number; dir: number; fresh: boolean }>();
    for (const seat of seated ? [me, 1 - me] : [turnOf(v), 1 - turnOf(v)])
      for (const t of v.trails[seat])
        for (const p of t.prints)
          marks.set(printAt(p), { seat, dir: printDir(p), fresh: v.n - t.n <= 2 });
    const spotted = news && news.at >= 0 && v.at[news.by] < 0 ? news.by : -1;
    const ghost = spotted >= 0 ? news!.at : -1;

    const told = (e: News) => {
      const where = e.at >= 0 ? ` in ${spot(e.at)}` : '';
      if (e.kind === 'egg') return `{${e.by}} took an egg${where}`;
      if (e.kind === 'steal') return `{${e.by}} stole an egg from {${1 - e.by}}${where}`;
      return `{${e.by}} left ${prints(e.prints)}`;
    };

    const cell = (i: number): MiniCell => {
      const kind = v.ground[i];
      const egg = v.eggs.includes(i);
      const here = [0, 1].filter((s) => v.at[s] === i);
      const mark = marks.get(i);
      const fox = here.length ? (here.includes(me) ? me : here[0]) : i === ghost ? spotted : -1;
      const what = [
        ...here.map((s) => `{${s}'s} fox`),
        i === ghost && `{${spotted}'s} fox seen here`,
        egg && 'egg',
        GROUND[kind],
      ].filter(Boolean);
      const name = spot(i);
      return {
        tint: kind === STREAM ? 'blue' : kind === ROCK ? 'gray' : undefined,
        piece:
          fox >= 0
            ? { seat: fox, art: 'fox', a11y: { thing: 'fox' } }
            : egg
              ? { art: 'egg', a11y: { thing: 'egg' } }
              : mark
                ? { seat: mark.seat, mark: heading(mark.dir), a11y: `{${mark.seat}'s} print` }
                : undefined,
        last: i === ghost,
        won: here.length === 1 && !!result?.winners.includes(here[0]),
        a11y: {
          label: `${name[0].toUpperCase()}${name.slice(1)}, ${what.join(', ')}`.slice(0, 80),
          about: [
            mark &&
              `{${mark.seat}'s} ${mark.fresh ? 'fresh' : 'fading'} print heading ${heading(mark.dir)}`,
          ],
        },
      };
    };

    const eggsNear = [...reach.keys()].filter((i) => v.eggs.includes(i));
    const moves: MiniTap[] = [];
    for (const [to, path] of reach) {
      const egg = v.eggs.includes(to);
      const steal = to === ghost && v.held[1 - me] > 0;
      const left = printsOf(v.ground, from, path).length;
      // A straight walk can also be asked for by direction.
      const dirs = path.map((c, k) => NEAR[k ? path[k - 1] : from].indexOf(c));
      const straight = dirs.every((d) => d === dirs[0]) ? heading(dirs[0]) : '';
      const aliases: string[] = [];
      if (straight) {
        aliases.push(`${path.length} ${straight}`, `${straight} ${path.length}`);
        if (path.length === 1) aliases.push(straight, `move ${straight}`);
      }
      if (egg && eggsNear.length === 1) aliases.push('take the egg', 'take egg');
      if (steal) aliases.push('steal the egg', 'steal', 'pounce');
      moves.push({
        to,
        move: ['sneak', path],
        a11y: {
          label: steal
            ? `Steal an egg in ${spot(to)}`
            : egg
              ? `Take the egg in ${spot(to)}`
              : `Move to ${spot(to)}`,
          icon: steal ? 'attack' : egg ? 'score' : 'move',
          thing: steal || egg ? undefined : 'go',
          aliases,
          about: [
            egg ? 'shows your rival where you are' : `leaves ${prints(left)}`,
            !egg && GROUND[v.ground[to]],
            plural(path.length, 'step'),
          ],
        },
      });
    }
    if (live)
      moves.push({
        to: 'menu',
        label: chance ? 'Give up' : 'Stay put',
        move: ['sneak', []],
        a11y: chance
          ? { label: 'Give up', icon: 'pass', caution: 'Ends the game' }
          : {
              label: 'Stay put',
              icon: 'pass',
              aliases: ['stay', 'pass', 'wait here', 'stay here'],
              about: ['leaves no prints'],
            },
      });

    const round = Math.min(ROUNDS, Math.floor(v.n / 2) + 1);
    const short = !news
      ? `Move up to ${REACH} squares`
      : news.kind === 'egg'
        ? `{${news.by}} took an egg`
        : news.kind === 'steal'
          ? `{${news.by}} stole an egg`
          : `{${news.by}} left ${prints(news.prints)}`;
    return {
      private: seated && !v.over,
      prompt: result ? '' : chance ? 'Last chance to steal' : short,
      a11y: {
        label: v.over
          ? 'Both foxes come out of hiding'
          : news
            ? told(news)
            : seated
              ? `Your fox is in ${spot(from)}`
              : 'Both foxes are hidden',
        about: result
          ? []
          : [
              seated && !!news && `your fox is in ${spot(from)}`,
              news?.kind === 'steal' && `the robbed fox bolts ${BOLT} squares away`,
              `turn ${round} of ${ROUNDS}`,
              v.eggs.length > 0 &&
                `eggs in ${v.eggs.map((e) => `${g.row(seen(e)) + 1}-${g.col(seen(e)) + 1}`).join(', ')} (row-column)`,
              'rock and the stream hide steps',
            ],
      },
      sides: [0, 1].map((seat) => ({ seat, art: 'fox' })),
      parts: [
        {
          a11y: 'Snowy field',
          ...miniGrid(g.rows, g.cols, cell, { look: 'framed', flip, marks: true }),
        },
      ],
      moves,
    };
  },
});
