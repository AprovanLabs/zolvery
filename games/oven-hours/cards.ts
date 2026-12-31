export type Kind = 'tip' | 'tool' | 'helper' | 'recipe';
export const KINDS: readonly Kind[] = ['tip', 'tool', 'helper', 'recipe'];

/** What a bonus counts. */
export type Count =
  // Other cards drawn this turn.
  | 'tools'
  | 'helpers'
  | 'recipes'
  // Every card drawn this turn, and the coins they earn.
  | 'hand'
  | 'coins'
  // Every card owned, this one included.
  | 'ownTools'
  | 'ownRecipes'
  | 'ownSame'
  | 'own';

export interface Bonus {
  gives: 'coins' | 'points';
  n: number;
  count: Count;
  /** Pays once for every this many counted. */
  every?: number;
  /** Pays once when at least this many are counted. */
  least?: number;
  /** Pays once when at most this many are counted. */
  most?: number;
}

export interface Item {
  id: string;
  name: string;
  kind: Kind;
  cost: number;
  coins?: number;
  points?: number;
  draw?: number;
  bonus?: Bonus;
  /** Extra points for each recipe drawn with it. */
  glaze?: number;
  /** Leaves the deck after it plays. */
  once?: boolean;
  /** Only worth stocking beside a helper that draws two or more. */
  crowd?: boolean;
  /** When the bonus pays, in a few words for the card. */
  brief?: string;
  /** The special rule in full. */
  about?: string;
}

const coins = (n: number, count: Count, o: Partial<Bonus> = {}): Bonus => ({
  gives: 'coins',
  n,
  count,
  ...o,
});
const points = (n: number, count: Count, o: Partial<Bonus> = {}): Bonus => ({
  gives: 'points',
  n,
  count,
  ...o,
});

export const ITEMS: readonly Item[] = [
  { id: 'tip', name: 'Tip', kind: 'tip', cost: 0, coins: 1 },

  // Tools
  { id: 'whisk', name: 'Whisk', kind: 'tool', cost: 3, coins: 2 },
  {
    id: 'kettle',
    name: 'Kettle',
    kind: 'tool',
    cost: 3,
    coins: 1,
    bonus: coins(2, 'recipes', { most: 0 }),
    brief: 'if no recipe',
    about: '+2 coins when no recipe is drawn with it.',
  },
  { id: 'scale', name: 'Scale', kind: 'tool', cost: 4, coins: 2, points: 1 },
  {
    id: 'tray',
    name: 'Tray',
    kind: 'tool',
    cost: 4,
    coins: 2,
    bonus: coins(1, 'ownRecipes', { every: 2 }),
    brief: 'per 2 recipes owned',
    about: '+1 coin for every 2 recipes you own.',
  },
  {
    id: 'ladle',
    name: 'Ladle',
    kind: 'tool',
    cost: 4,
    coins: 2,
    bonus: coins(2, 'tools'),
    brief: 'per other tool',
    about: '+2 coins for each other tool drawn with it.',
  },
  { id: 'mixer', name: 'Mixer', kind: 'tool', cost: 5, coins: 4 },
  {
    id: 'torch',
    name: 'Torch',
    kind: 'tool',
    cost: 5,
    coins: 2,
    glaze: 3,
    brief: 'to each recipe',
    about: 'Each recipe drawn with it earns 3 more points.',
  },
  { id: 'oven', name: 'Oven', kind: 'tool', cost: 7, coins: 7 },

  // Helpers
  { id: 'intern', name: 'Intern', kind: 'helper', cost: 4, draw: 1, coins: 2 },
  { id: 'runner', name: 'Runner', kind: 'helper', cost: 4, draw: 2 },
  { id: 'porter', name: 'Porter', kind: 'helper', cost: 7, draw: 2, coins: 2 },
  { id: 'taster', name: 'Taster', kind: 'helper', cost: 6, draw: 2, points: 2 },
  { id: 'chef', name: 'Chef', kind: 'helper', cost: 9, draw: 3, coins: 2, points: 2 },

  // Recipes
  { id: 'scone', name: 'Scone', kind: 'recipe', cost: 3, points: 1, coins: 1 },
  { id: 'loaf', name: 'Loaf', kind: 'recipe', cost: 4, points: 3 },
  {
    id: 'muffin',
    name: 'Muffin',
    kind: 'recipe',
    cost: 4,
    points: 2,
    bonus: points(2, 'recipes'),
    brief: 'per other recipe',
    about: '+2 points for each other recipe drawn with it.',
  },
  {
    id: 'bun',
    name: 'Bun',
    kind: 'recipe',
    cost: 4,
    points: 1,
    bonus: points(1, 'own', { every: 4 }),
    brief: 'per 4 cards owned',
    about: '+1 point for every 4 cards you own.',
  },
  {
    id: 'bagel',
    name: 'Bagel',
    kind: 'recipe',
    cost: 5,
    points: 3,
    bonus: points(1, 'ownSame'),
    brief: 'per Bagel owned',
    about: '+1 point for each Bagel you own, this one too.',
  },
  {
    id: 'pretzel',
    name: 'Pretzel',
    kind: 'recipe',
    cost: 5,
    points: 3,
    bonus: points(3, 'tools'),
    brief: 'per tool',
    about: '+3 points for each tool drawn with it.',
  },
  {
    id: 'waffle',
    name: 'Waffle',
    kind: 'recipe',
    cost: 5,
    points: 3,
    bonus: points(1, 'coins', { every: 2 }),
    brief: 'per 2 coins earned',
    about: '+1 point for every 2 coins earned this turn.',
  },
  { id: 'flan', name: 'Flan', kind: 'recipe', cost: 5, points: 3, coins: 2 },
  { id: 'pie', name: 'Pie', kind: 'recipe', cost: 6, points: 7 },
  {
    id: 'tart',
    name: 'Tart',
    kind: 'recipe',
    cost: 6,
    points: 5,
    bonus: points(1, 'ownTools'),
    brief: 'per tool owned',
    about: '+1 point for each tool you own.',
  },
  {
    id: 'eclair',
    name: 'Éclair',
    kind: 'recipe',
    cost: 6,
    points: 2,
    bonus: points(3, 'helpers'),
    crowd: true,
    brief: 'per helper',
    about: '+3 points for each helper drawn with it.',
  },
  {
    id: 'strudel',
    name: 'Strudel',
    kind: 'recipe',
    cost: 6,
    points: 4,
    bonus: points(4, 'hand', { least: 6 }),
    crowd: true,
    brief: 'with 6+ cards',
    about: '+4 points when you draw 6 or more cards this turn.',
  },
  {
    id: 'souffle',
    name: 'Soufflé',
    kind: 'recipe',
    cost: 7,
    points: 16,
    once: true,
    brief: 'Bakes once',
    about: 'Bakes once, then leaves your deck.',
  },
  { id: 'cake', name: 'Cake', kind: 'recipe', cost: 8, points: 10 },
  { id: 'torte', name: 'Torte', kind: 'recipe', cost: 10, points: 12 },
];

/** Each item's kind as a number: 0 tip, 1 tool, 2 helper, 3 recipe. */
export const KIND: readonly number[] = ITEMS.map((c) => KINDS.indexOf(c.kind));

export const indexOf = (id: string) => ITEMS.findIndex((c) => c.id === id);

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Everything a card does, in words. */
export function describe(it: Item): string {
  const parts: string[] = [];
  if (it.draw) parts.push(`Draw ${plural(it.draw, 'more card')}.`);
  const flat = [it.coins && plural(it.coins, 'coin'), it.points && plural(it.points, 'point')]
    .filter(Boolean)
    .join(' and ');
  if (flat) parts.push(`${flat}.`);
  if (it.about) parts.push(it.about);
  return parts.join(' ');
}
