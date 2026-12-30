import type { ComponentType } from 'react';
import type { GameDetail, Profile } from 'zolvery/platform';
import type { MatchHost } from 'zolvery/runtime';
import type { Route } from './router';
import type { HostSource } from './sources';

/** Places one feature can fill inside another's page. */
export interface Slots {
  /** Right end of the top bar. */
  header: Record<string, never>;
  /** A section of the game page's side panel. */
  'game.panel': { game: GameDetail; host: MatchHost | null };
  /** A section of a player's profile page, such as recent results. */
  'profile.section': { profile: Profile };
}

export type SlotEntry<K extends keyof Slots> = {
  order?: number;
  component: ComponentType<Slots[K]>;
};

/** The default export of `src/<feature>/index.tsx`. */
export interface Feature {
  routes?: Route[];
  slots?: { [K in keyof Slots]?: SlotEntry<K>[] };
  sources?: HostSource[];
}

export const defineFeature = (f: Feature) => f;
