// The first iPhone screenshot for 1.1, where the Games tab shows the website's home. It takes the
// place and headline of `catalog` in the shared lineup. `pnpm marketing render app-store-1.1`.
import { lineup, storefront } from '../../compose/index.mjs';
import { scenes } from '../store-lineup/lineup.mjs';

const set = lineup('apple', { scenes: { home: scenes.catalog }, screenshots: [{ shot: 'home', name: 'catalog' }] });
export const { stills, device } = storefront({ store: 'apple', ...set });
