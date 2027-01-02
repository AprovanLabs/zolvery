import {
  defineMini,
  type MiniMove,
  type MiniView,
  miniTable,
  miniTableTool,
  miniTableWords,
} from 'zolvery';
import { aimOf, CARDS, DECKS, READY } from './cards';
import {
  type Ally,
  choosing,
  known,
  type News,
  over,
  pushes,
  ROUNDS,
  roundOf,
  targets,
  textOf,
  type View,
} from './rules';

const BRIDGES = ['left', 'middle', 'right'];
const ALSO = [
  ['left', 'first', 'west'],
  ['middle', 'center', 'centre', 'second'],
  ['right', 'third', 'east'],
];
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const nameOf = (id: string) => CARDS[id].name;
const facts = (id: string) => {
  const c = CARDS[id];
  return [
    `costs ${count(c.cost, 'favor')}${c.grit === undefined ? ', a trick' : `, ${c.grit} grit`}`,
    textOf(id),
  ];
};

interface Work {
  deck: string[];
  from: string | null;
  editing: boolean;
}

function readWork(d: any): Work {
  const ok =
    d &&
    Array.isArray(d.deck) &&
    d.deck.length <= DECKS.size &&
    d.deck.every((c: unknown) => typeof c === 'string' && DECKS.limit(c) > 0);
  return ok
    ? { deck: d.deck, from: typeof d.from === 'string' ? d.from : null, editing: !!d.editing }
    : { deck: [...READY[0].cards], from: READY[0].id, editing: false };
}

function setup(draft: unknown): MiniView {
  const work = readWork(draft);
  const draftOf = { name: 'deck', key: 'deck' };
  const base = READY.find((d) => d.id === work.from) ?? READY[0];
  const edit = (d: (typeof READY)[number]) =>
    miniTableTool(
      `Edit the ${d.name} deck`,
      {
        draft: { deck: [...d.cards], from: d.id, editing: true },
        quick: true,
        news: `Editing ${d.name}. Remove and add cards`,
      },
      { icon: 'build', aliases: [`edit ${d.name}`, `build ${d.name}`, `customize ${d.name}`] },
    );

  if (!work.editing) {
    const table = miniTable('Decks', { fuzzy: true });
    const moves: MiniMove[] = READY.map((d) => ({
      to: table.at(
        table.add({ name: d.name, also: [d.name.replace(/(folk|s|callers)$/, '')], find: d.name }),
      ),
      move: ['choose', [...d.cards]],
      a11y: miniTableWords(`Play the ${d.name} deck`, {
        icon: 'choose',
        aliases: [`play ${d.name}`, `${d.name} deck`],
        about: [d.about],
      }),
    }));
    moves.push(...READY.map(edit));
    moves.push(
      miniTableTool(
        'Edit deck',
        {
          draft: { ...work, editing: true },
          quick: true,
          news: `Editing ${base.name}. Remove and add cards`,
        },
        {
          icon: 'build',
          aliases: ['build a deck', 'build my own deck', 'custom deck', 'customize'],
        },
      ),
    );
    const { part, cues } = table.done();
    return {
      prompt: 'Choose a deck',
      a11y: 'Choose a deck to play.',
      draft: draftOf,
      parts: [part],
      moves,
      cues,
    };
  }

  const { deck } = work;
  const group = DECKS.groups(base.cards)[0];
  const pool = DECKS.pool.filter((c) => !CARDS[c].group || CARDS[c].group === group);
  const table = miniTable('Cards to choose from', {
    verbs: {
      add: ['include', 'put in', 'insert', 'plus', 'more'],
      remove: ['drop', 'cut', 'delete', 'take out', 'minus', 'fewer', 'less', 'without'],
    },
  });
  const change = (next: string[], news: string) => ({
    draft: { ...work, deck: next },
    quick: true,
    news: `${news}. ${next.length} of ${DECKS.size}`,
  });
  const moves: MiniMove[] = [];
  for (const c of pool) {
    const n = DECKS.count(deck, c);
    const to = table.at(
      table.add({ name: nameOf(c), find: `Add ${nameOf(c)}`, label: `${nameOf(c)}, ${n} in deck` }),
    );
    const about = [`${n} in the deck`, ...facts(c)];
    if (n > 0)
      moves.push({
        to,
        ...change(DECKS.remove(deck, c), `Removed ${nameOf(c)}`),
        a11y: miniTableWords(`Remove ${nameOf(c)}`, { icon: 'discard', about }),
      });
    if (DECKS.canAdd(deck, c))
      moves.push({
        to,
        ...change(DECKS.add(deck, c), `Added ${nameOf(c)}`),
        a11y: miniTableWords(`Add ${nameOf(c)}`, { icon: 'keep', about }),
      });
  }
  const short = DECKS.size - deck.length;
  if (!DECKS.problem(deck))
    moves.push({
      to: 'tools:play',
      move: ['choose', deck],
      a11y: {
        label: 'Play this deck',
        icon: 'yes',
        aliases: ['play', 'play deck', 'done', 'start', 'ready'],
      },
    });
  if (short > 0)
    moves.push(
      miniTableTool(
        `Fill ${short} more`,
        change(DECKS.fill(deck, { prefer: base.cards, group }), 'Filled the deck'),
        {
          icon: 'build',
          aliases: ['fill', 'fill the deck', 'fill it', 'autofill'],
        },
      ),
    );
  if (deck.length)
    moves.push(
      miniTableTool('Empty the deck', change([], 'Emptied the deck'), {
        icon: 'discard',
        aliases: ['clear all', 'clear the deck', 'start from scratch'],
        caution: false,
      }),
    );
  if (!DECKS.same(deck, base.cards))
    moves.push(
      miniTableTool(`Restore ${base.name}`, change([...base.cards], `Restored ${base.name}`), {
        icon: 'undo',
        aliases: ['reset', 'reset deck', 'restore'],
        caution: false,
      }),
    );
  moves.push(
    miniTableTool(
      'Back to the decks',
      {
        draft: { deck: [...base.cards], from: base.id, editing: false },
        quick: true,
        news: 'Choose a deck',
      },
      { icon: 'left', aliases: ['back', 'other decks', 'choose another deck'] },
    ),
  );
  const { part, cues } = table.done();
  return {
    prompt: `Build your deck: ${deck.length} of ${DECKS.size} cards`,
    a11y: `Building a ${base.name} deck with ${deck.length} of ${DECKS.size} cards.`,
    draft: draftOf,
    parts: [part, { id: 'tools', choices: { items: [{ id: 'play', label: 'Play' }] } }],
    moves,
    cues,
  };
}

function tell(e: News | null): string {
  if (!e) return '';
  if (e.card) return `{${e.by}} played ${nameOf(e.card)}. `;
  const hit = (e.push ?? []).reduce((n, p) => n + p.hit, 0);
  return hit ? `{${e.by}} advanced and hit for ${hit}. ` : `{${e.by}} ended the turn. `;
}

export default defineMini<View>({
  voiceOnly: true,
  scored: true,
  view(v, { me, myTurn, result, watching, draft }) {
    const live = myTurn && !result && !watching;
    if (choosing(v)) return live ? setup(draft) : { a11y: 'Players are choosing decks.' };
    const mine = v.sides[me];
    const rival = v.sides[1 - me];
    const stand = `${tell(v.last)}Round ${roundOf(v)} of ${ROUNDS}. You have ${count(mine.favors, 'favor')}.`;
    if (!live || over(v)) return { a11y: watching ? `Round ${roundOf(v)} of ${ROUNDS}.` : stand };

    const here = known(v, me);
    const table = miniTable('Bridges and your hand', { ask: 'Which bridge?' });
    const ally = (a: Ally | null) =>
      a
        ? `${nameOf(a.id)} with ${a.grit} grit${a.lull ? ', dozing' : a.fresh ? ', arriving' : ''}`
        : 'empty';
    // One thing for each bridge, found on the side the cards in hand aim at.
    const open = v.hand.map((c) => targets(here, me, c));
    const aims = (side: 'here' | 'across', lane: number) =>
      table.add({
        name: `${BRIDGES[lane]} bridge`,
        also: [
          ...ALSO[lane],
          `${BRIDGES[lane]} lane`,
          `bridge ${lane + 1}`,
          `lane ${lane + 1}`,
          ...((side === 'across' ? rival : mine).lanes[lane] &&
          v.hand.some(
            (c, i) => CARDS[c].grit === undefined && aimOf(c) === side && open[i].includes(lane),
          )
            ? [nameOf((side === 'across' ? rival : mine).lanes[lane]!.id)]
            : []),
        ],
        find: `#lane:${side === 'across' ? 1 - me : me}:${lane}`,
        label: `${BRIDGES[lane]} bridge: yours ${ally(mine.lanes[lane])}, across ${ally(rival.lanes[lane])}`,
      });
    const spots = {
      here: [0, 1, 2].map((l) => aims('here', l)),
      across: [0, 1, 2].map((l) => aims('across', l)),
    };

    const moves: MiniMove[] = [];
    v.hand.forEach((c, i) => {
      if (!open[i].length || v.hand.indexOf(c) !== i) return;
      const from = table.at(
        table.add({ name: nameOf(c), find: `#${c}`, label: nameOf(c), about: facts(c) }),
      );
      const side = aimOf(c);
      for (const lane of open[i]) {
        if (lane < 0 || !side) {
          moves.push({
            to: from,
            move: ['play', { card: c }],
            a11y: miniTableWords(`Play ${nameOf(c)}`, { icon: 'card', about: facts(c) }),
          });
          continue;
        }
        const foe = rival.lanes[lane];
        moves.push({
          from,
          to: table.at(spots[side][lane]),
          move: ['play', { card: c, lane }],
          a11y: miniTableWords(`Play ${nameOf(c)} on the ${BRIDGES[lane]} bridge`, {
            icon: 'card',
            about: [...facts(c), foe ? `faces ${ally(foe)}` : 'no rival across'],
          }),
        });
      }
    });
    const now = pushes(mine.lanes, rival.lanes);
    const hit = now.reduce((n, p) => n + p.hit, 0);
    const clash = now.some((p) => p.clash);
    const label = hit ? `Advance and hit for ${hit}` : clash ? 'Advance and clash' : 'End turn';
    moves.push({
      to: 'tools:end',
      move: ['advance'],
      a11y: miniTableWords(label, {
        icon: hit || clash ? 'attack' : 'pass',
        aliases: ['advance', 'end turn', 'end my turn', 'done', 'pass', 'attack'],
        about: [mine.favors > 0 && `keeps ${count(mine.favors, 'favor')}`],
      }),
    });
    const { part, cues } = table.done();
    return {
      prompt: moves.length > 1 ? 'Play a card or end your turn' : 'Nothing left to play',
      a11y: stand,
      parts: [part, { id: 'tools', choices: { items: [{ id: 'end', label }] } }],
      moves,
      cues,
    };
  },
});
