import {
  type Ability,
  type AbilityEffect,
  deckOf,
  deckRules,
  type LaneAim,
  type ReadyDeck,
} from 'zolvery';

export type Guild = 'hedge' | 'tinker' | 'wind';
export type When = 'turn' | 'gone';
export type Act = 'hurt' | 'boost' | 'lull' | 'draw' | 'gain' | 'mend' | 'strike';
export type Trait = 'plated' | 'glide';
export type Effect = AbilityEffect<Act, When, LaneAim>;

export interface GorgeCard extends Ability<Act, When, LaneAim> {
  cost: number;
  /** Grit of an ally. Tricks have none. */
  grit?: number;
  group?: Guild;
  trait?: Trait;
}

export const GUILDS: Record<Guild, { name: string; about: string; face: string }> = {
  hedge: { name: 'Hedgefolk', about: 'Grow strong and mend', face: 'oak' },
  tinker: { name: 'Tinkers', about: 'Armor up and strike', face: 'engine' },
  wind: { name: 'Windcallers', about: 'Glide past rivals', face: 'roc' },
};
export const GUILD_IDS: Guild[] = ['hedge', 'tinker', 'wind'];

const fx = (when: When | null, act: Act, n = 1, to?: LaneAim): Effect => ({
  do: act,
  n,
  ...(when && { when }),
  ...(to && { to }),
});
const grow = fx('turn', 'boost', 1, 'here');

const ally = (
  group: Guild | undefined,
  name: string,
  cost: number,
  grit: number,
  more: { trait?: Trait; effects?: Effect[] } = {},
): GorgeCard => ({ name, cost, grit, aims: true, ...(group && { group }), ...more });
const trick = (
  group: Guild | undefined,
  name: string,
  cost: number,
  ...f: Effect[]
): GorgeCard => ({
  name,
  cost,
  ...(group && { group }),
  aims: f.some((e) => e.to === 'here' || e.to === 'across'),
  effects: f,
});

export const CARDS: Record<string, GorgeCard> = {
  // Hedgefolk
  acorn: ally('hedge', 'Acorn Imp', 1, 2, { effects: [fx('gone', 'mend', 2)] }),
  hog: ally('hedge', 'Burr Hog', 2, 2, { effects: [grow, fx(null, 'gain', 1)] }),
  nurse: ally('hedge', 'Cap Nurse', 2, 2, {
    effects: [fx(null, 'mend', 2), fx(null, 'gain', 1)],
  }),
  snail: ally('hedge', 'Shell Snail', 2, 3, { trait: 'plated' }),
  toad: ally('hedge', 'Fen Toad', 3, 3, { effects: [grow, fx(null, 'mend', 1)] }),
  bloom: ally('hedge', 'Sun Herald', 3, 3, { effects: [fx(null, 'boost', 1, 'beside')] }),
  stag: ally('hedge', 'Ivy Stag', 4, 5, { effects: [fx(null, 'mend', 1)] }),
  oak: ally('hedge', 'Elder Oak', 5, 6, { effects: [fx('turn', 'boost', 1, 'others')] }),
  rain: trick('hedge', 'Soft Rain', 1, fx(null, 'boost', 1, 'mine'), fx(null, 'mend', 1)),
  vines: trick('hedge', 'Snare Vines', 1, fx(null, 'lull', 1, 'across'), fx(null, 'draw')),

  // Tinkers
  mouse: ally('tinker', 'Tin Mouse', 1, 2, { effects: [fx(null, 'strike', 1)] }),
  kettle: ally('tinker', 'Kettle Bot', 2, 2, { effects: [fx('gone', 'hurt', 3, 'across')] }),
  sentry: ally('tinker', 'Pot Sentry', 2, 2, {
    trait: 'plated',
    effects: [fx('gone', 'strike', 2)],
  }),
  rivet: ally('tinker', 'Riveter', 3, 4, { effects: [fx(null, 'hurt', 1, 'across')] }),
  hound: ally('tinker', 'Cog Hound', 3, 3, { effects: [fx(null, 'strike', 2)] }),
  ram: ally('tinker', 'Brass Ram', 4, 5, { trait: 'plated' }),
  forge: ally('tinker', 'Stoker', 4, 4, { effects: [fx('turn', 'hurt', 2, 'across')] }),
  engine: ally('tinker', 'Big Engine', 5, 5, { effects: [fx(null, 'hurt', 1, 'theirs')] }),
  bolt: trick('tinker', 'Loose Bolt', 2, fx(null, 'hurt', 3, 'across')),
  steam: trick('tinker', 'Steam Vent', 4, fx(null, 'hurt', 2, 'theirs')),

  // Windcallers
  moth: ally('wind', 'Paper Moth', 1, 2, { trait: 'glide' }),
  dove: ally('wind', 'Post Dove', 1, 1, { effects: [fx(null, 'draw')] }),
  owl: ally('wind', 'Dusk Owl', 2, 3, {
    effects: [fx(null, 'lull', 1, 'across'), fx('gone', 'gain', 1)],
  }),
  heron: ally('wind', 'Gust Heron', 3, 3, { trait: 'glide', effects: [fx('gone', 'gain', 1)] }),
  cloud: ally('wind', 'Rain Cloud', 3, 4, { effects: [fx('gone', 'draw', 1)] }),
  vane: ally('wind', 'Wind Witch', 4, 5, { effects: [fx(null, 'lull', 1, 'theirs')] }),
  gale: ally('wind', 'Gale Sprite', 4, 5, { effects: [fx('turn', 'strike', 1)] }),
  roc: ally('wind', 'Storm Roc', 5, 5, { trait: 'glide' }),
  draft: trick('wind', 'Updraft', 2, fx(null, 'boost', 2, 'here'), fx(null, 'gain', 1)),
  squall: trick('wind', 'Squall', 2, fx(null, 'hurt', 2, 'across'), fx(null, 'lull', 1, 'across')),

  // Wanderers, for any deck
  mule: ally(undefined, 'Pack Mule', 1, 2, { effects: [fx('gone', 'gain', 1)] }),
  bard: ally(undefined, 'Road Bard', 2, 2, { effects: [fx(null, 'mend', 1), fx('gone', 'draw')] }),
  toll: ally(undefined, 'Tollkeeper', 3, 4, { effects: [fx('gone', 'gain', 1)] }),
  giant: ally(undefined, 'Hill Giant', 5, 7),
  patch: trick(undefined, 'Patch Kit', 1, fx(null, 'boost', 1, 'here'), fx(null, 'mend', 2)),
  boulder: trick(undefined, 'Boulder', 4, fx(null, 'hurt', 5, 'across')),
};

export const DECKS = deckRules({ cards: CARDS, size: 16, copies: 2, groups: 1 });

const ready = (id: Guild, counts: Record<string, number>): ReadyDeck => ({
  id,
  name: GUILDS[id].name,
  about: GUILDS[id].about,
  cards: DECKS.sort(deckOf(counts)),
});

export const READY: ReadyDeck[] = [
  ready('hedge', {
    acorn: 2,
    hog: 2,
    nurse: 1,
    snail: 2,
    toad: 2,
    bloom: 2,
    stag: 1,
    oak: 1,
    rain: 1,
    vines: 1,
    patch: 1,
  }),
  ready('tinker', {
    mouse: 2,
    kettle: 2,
    sentry: 2,
    rivet: 2,
    hound: 2,
    ram: 2,
    forge: 1,
    engine: 1,
    bolt: 1,
    steam: 1,
  }),
  ready('wind', {
    moth: 2,
    dove: 1,
    owl: 2,
    heron: 2,
    cloud: 2,
    vane: 1,
    gale: 2,
    roc: 1,
    draft: 1,
    squall: 1,
    mule: 1,
  }),
];

/** Which side a trick is aimed at, or null when it needs no bridge. */
export function aimOf(id: string): 'here' | 'across' | null {
  const c = CARDS[id];
  if (c.grit !== undefined) return 'here';
  for (const e of c.effects ?? []) if (e.to === 'here' || e.to === 'across') return e.to;
  return null;
}
