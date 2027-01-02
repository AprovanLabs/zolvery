import { defineMini, type MiniMove, miniTable, miniTableTool, miniTableWords, whim } from 'zolvery';
import { type Build, extra, KINDS, type Kind, part, partsOf } from './beast';
import {
  type Beast,
  BUDGET,
  buildProblem,
  costOf,
  type Day,
  has,
  invent,
  MAX_EXTRAS,
  sameBuild,
  type Tray,
  wear,
} from './day';
import { TRAITS } from './traits';

interface Seen {
  day: Day;
  start: Build;
  words: [number, number];
  beast: Beast | null;
}
/** The draft game.tsx keeps. `tab` follows the part last chosen by voice. */
interface Draft {
  build: Build;
  past: Build[];
  naming: boolean;
  words: [number, number];
  tab?: Kind;
}

const KIND: Record<Kind, string> = { body: 'body', legs: 'legs', eyes: 'eyes', extra: '' };
const TABS: Record<Kind, string> = { body: 'Body', legs: 'Legs', eyes: 'Eyes', extra: 'Extras' };
const count = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

const fits = (b: any, tray: Tray): b is Build =>
  !!b &&
  typeof b === 'object' &&
  tray.body.includes(b.body) &&
  tray.legs.includes(b.legs) &&
  tray.eyes.includes(b.eyes) &&
  Array.isArray(b.extras) &&
  b.extras.length <= MAX_EXTRAS &&
  b.extras.every((x: string) => tray.extra.includes(x));
const index = (i: unknown, n: number) =>
  Number.isInteger(i) && (i as number) >= 0 && (i as number) < n;

function read(d: any, v: Seen): Draft {
  const { day } = v;
  if (
    !d ||
    !fits(d.build, day.tray) ||
    !Array.isArray(d.past) ||
    !d.past.every((b: unknown) => fits(b, day.tray)) ||
    !Array.isArray(d.words) ||
    !index(d.words[0], day.first.length) ||
    !index(d.words[1], day.second.length)
  )
    return { build: v.start, past: [], naming: false, words: v.words };
  return { ...d, naming: !!d.naming };
}

const seedOf = (t: string) => {
  let h = 7;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
  return h;
};

export default defineMini<Seen>({
  voiceOnly: true,
  view(v, { myTurn, result, watching, daily, draft }) {
    const { day } = v;
    if (v.beast) return { a11y: `${v.beast.name} is finished.` };
    if (!myTurn || result || watching) return { a11y: `${day.habitat}. ${day.problem}` };
    const d = read(draft, v);
    const { build, past, words } = d;
    const shared = { name: 'beast', key: `${day.habitat}|${day.tray.extra.join()}` };
    const seed = seedOf(JSON.stringify([build, words, past.length, v.words]));
    let turn = 0;
    const chance = () => whim(seed, ++turn);
    const cost = costOf(build);
    const over = cost - BUDGET;
    const name = `${day.first[words[0]]} ${day.second[words[1]]}`;
    const called = (w: [number, number]) => `${day.first[w[0]]} ${day.second[w[1]]}`;
    const rename = (w: [number, number]) => ({
      draft: { ...d, words: w },
      quick: true,
      news: called(w),
    });
    const moves: MiniMove[] = [];

    if (d.naming && !buildProblem(build, day.tray)) {
      const table = miniTable('Names', { fuzzy: true });
      const a = day.first.map((w, i) =>
        table.add({ name: w, find: w, ...(i === words[0] ? { on: true as const } : {}) }),
      );
      const b = day.second.map((w, i) =>
        table.add({ name: w, find: w, ...(i === words[1] ? { on: true as const } : {}) }),
      );
      const offer = (w: [number, number], at: { to: string | number; from?: string | number }) =>
        moves.push({ ...at, ...rename(w), a11y: { label: `Call it ${called(w)}`, icon: 'word' } });
      day.first.forEach((_, i) => {
        if (i !== words[0]) offer([i, words[1]], { to: table.at(a[i]) });
      });
      day.second.forEach((_, j) => {
        if (j !== words[1]) offer([words[0], j], { to: table.at(b[j]) });
      });
      // Whole names in one breath, while they stay few.
      if (a.length * b.length <= 100)
        for (let i = 0; i < a.length; i++)
          for (let j = 0; j < b.length; j++)
            if (i !== words[0] && j !== words[1])
              offer([i, j], { from: table.at(a[i]), to: table.at(b[j]) });
      const other = (n: number, i: number) => (i + 1 + Math.floor(chance() * (n - 1))) % n;
      moves.push(
        {
          to: 'tools:go',
          move: ['submit', { ...build, name }],
          a11y: miniTableWords(`${daily ? 'Release' : 'Finish'} ${name}`, {
            icon: 'yes',
            aliases: ['release it', 'release', 'finish', 'done', 'submit'],
            ...(daily ? { caution: 'You get one creature a day' } : {}),
          }),
        },
        miniTableTool(
          'Shuffle the name',
          rename([other(a.length, words[0]), other(b.length, words[1])]),
          {
            icon: 'swap',
            aliases: ['shuffle', 'another name', 'new name', 'random name'],
          },
        ),
        miniTableTool(
          'Back to building',
          { draft: { ...d, naming: false }, quick: true, news: 'Back to building' },
          { icon: 'undo', aliases: ['back', 'keep building', 'change parts'] },
        ),
      );
      const { part: p, cues } = table.done();
      return {
        prompt: `Name it. Now called ${name}`,
        a11y: `Choosing a name. It is called ${name}.`,
        draft: shared,
        parts: [
          p,
          {
            id: 'tools',
            choices: { items: [{ id: 'go', label: daily ? 'Release it' : 'Finish' }] },
          },
        ],
        moves,
        cues,
      };
    }

    const table = miniTable('Parts', {
      verbs: {
        remove: ['take off', 'drop', 'lose', 'without', 'delete'],
      },
    });
    const change = (next: Build, news: string, tab = d.tab) => {
      const left = BUDGET - costOf(next);
      return {
        draft: {
          ...d,
          build: next,
          past: [...past.slice(-9), build],
          naming: false,
          ...(tab ? { tab } : {}),
        },
        quick: true,
        news: `${news} ${left < 0 ? `${-left} over.` : `${left} left.`}`.slice(0, 140),
      };
    };
    for (const kind of KINDS) {
      // A part on another tab is pointed out by its tab.
      const tab = table.add({ find: TABS[kind], label: TABS[kind] });
      for (const id of day.tray[kind]) {
        const p = part[id];
        const low = p.name.toLowerCase();
        const worn = kind === 'extra' ? build.extras.includes(id) : build[kind] === id;
        const next = wear(build, kind, id);
        const k = KIND[kind];
        const full = k && !low.includes(k) ? `${low} ${k}` : low;
        const called = k && !low.includes(k) && !low.endsWith('s') ? full : low;
        const to = table.at(
          table.add({
            name: low,
            ...(full !== low ? { also: [full] } : {}),
            find: p.name,
            in: tab,
            label: `${p.name}${k ? `, ${k}` : ''}`,
            ...(worn ? { on: true as const } : {}),
          }),
        );
        if (sameBuild(next, build) || next.extras.length > MAX_EXTRAS) continue;
        const swapped =
          kind === 'extra' && !worn
            ? build.extras.find((x) => extra[x].spot === extra[id].spot)
            : undefined;
        const helps = day.needs
          .filter((t) => p.traits.includes(t))
          .map((t) => `helps: ${TRAITS[t].toLowerCase()}`);
        if (worn)
          moves.push({
            to,
            ...change(next, `${p.name} taken off.`, kind),
            a11y: miniTableWords(`Remove the ${low}`, {
              icon: 'discard',
              about: [`frees ${count(p.cost)}`],
            }),
          });
        else
          moves.push({
            to,
            ...change(next, `It ${p.does}.`, kind),
            a11y: miniTableWords(`${kind === 'extra' ? 'Add' : 'Use'} the ${called}`, {
              icon: 'build',
              value: p.cost,
              about: [
                count(p.cost),
                ...helps,
                swapped && `replaces the ${part[swapped].name.toLowerCase()}`,
                `it ${p.does}`,
              ],
            }),
          });
      }
    }
    if (!buildProblem(build, day.tray))
      moves.push({
        to: 'tools:go',
        draft: { ...d, naming: true },
        quick: true,
        news: `Name it. Now called ${name}`,
        a11y: {
          label: 'Name it',
          icon: 'word',
          aliases: ['name', 'next', 'done', 'finished', 'give it a name'],
        },
      });
    let mix = invent(day.tray, day.needs, chance);
    for (let i = 0; i < 4 && sameBuild(mix, build); i++) mix = invent(day.tray, day.needs, chance);
    if (!sameBuild(mix, build))
      moves.push(
        miniTableTool('Mix up the parts', change(mix, 'A fresh mix.'), {
          icon: 'swap',
          aliases: ['mix up', 'mix it up', 'shuffle', 'random', 'surprise me'],
        }),
      );
    if (past.length)
      moves.push(
        miniTableTool(
          'Undo the last change',
          {
            draft: { ...d, build: past[past.length - 1], past: past.slice(0, -1) },
            quick: true,
            news: 'Undone',
          },
          { icon: 'undo' },
        ),
      );
    const missing = day.needs.filter((t) => !has(build, t)).map((t) => TRAITS[t].toLowerCase());
    const { part: p, cues } = table.done();
    return {
      prompt:
        over > 0
          ? `${count(over)} over. Swap in something cheaper`
          : 'Choose parts for your creature',
      a11y: miniTableWords(
        `${day.habitat}: ${day.problem}`,
        {
          about: [
            `has ${partsOf(build)
              .map((x) => x.name.toLowerCase())
              .join(', ')}`,
            `${cost} of ${BUDGET} points spent`,
            missing.length ? `still needs to ${missing.join(' and ')}` : 'has all it needs',
            build.extras.length >= MAX_EXTRAS && 'wears three extras, the most it can',
          ],
        },
        200,
      ),
      draft: shared,
      parts: [p, { id: 'tools', choices: { items: [{ id: 'go', label: 'Name it' }] } }],
      moves,
      cues,
    };
  },
});
