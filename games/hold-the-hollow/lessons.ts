import type { Lesson } from 'zolvery';

/** What the tips look at. */
export interface Moment {
  hour: number;
  live: boolean;
  learning: boolean;
  /** What the card being aimed does. */
  aiming: string;
  played: number;
  walked: boolean;
  canWalk: boolean;
  idle: boolean;
  danger: number;
  resting: boolean;
  team: boolean;
}

const free = (m: Moment) => m.live && !m.learning && !m.aiming;

export const LESSONS: Lesson<Moment>[] = [
  {
    id: 'learn',
    when: (m) => m.live && m.learning,
    done: (m) => m.hour > 1,
    text: 'Choose a new card. It stays in your hand for good.',
  },
  {
    id: 'aim',
    when: (m) => !!m.aiming,
    done: (m) => m.played > 0 || m.hour > 0,
    text: (m) => `${m.aiming} Tap a marked spot.`,
  },
  {
    id: 'danger',
    when: (m) => free(m) && m.danger > 0,
    done: (m) => m.hour > 3,
    text: 'Red frost strikes this hour. Each point costs 1 warmth.',
  },
  {
    id: 'card',
    when: (m) => free(m) && !m.idle,
    done: (m) => m.played > 0 || m.hour > 0,
    text: 'Frost is coming. Tap a card to stop it with your embers.',
  },
  {
    id: 'walk',
    when: (m) => free(m) && m.canWalk,
    done: (m) => m.walked || m.hour > 1,
    text: 'Tap a dotted spot to walk once an hour, for free.',
  },
  {
    id: 'end',
    when: free,
    done: (m) => m.hour > 0,
    text: 'Done? End your turn. Then frost moves and dashed frost lands.',
  },
  {
    id: 'rest',
    when: (m) => free(m) && m.resting && m.played === 0,
    done: (m) => m.hour > 1,
    text: 'Played cards rest for an hour. Unspent embers carry over.',
  },
  {
    id: 'goal',
    when: (m) => free(m) && m.hour >= 1,
    done: (m) => m.hour > 2,
    text: (m) =>
      m.team
        ? 'Fill the frost meter together to win. Shields count too.'
        : 'Fill the frost meter to win. Shields count too.',
  },
  {
    id: 'brighter',
    when: (m) => free(m) && m.hour === 3,
    done: (m) => m.hour > 3,
    text: 'From now on you gain 4 embers each hour.',
  },
];
