// App Store screenshots and app preview. The lineup is shared with Google Play, and the toolkit
// records its game scenes. `pnpm marketing shots app-store` lists the native screens to capture.
// `pnpm marketing render app-store --captures <dir>` renders them all.
import { storefront } from '../../compose/index.mjs';
import { storeLineup } from '../store-lineup/lineup.mjs';
import { IMESSAGE, nativeCaptures } from '../store-lineup/native.mjs';

const native = nativeCaptures({
  catalog: ['royal-game-of-ur', 'afterletter', 'hockey', 'cabbage-watch', 'klondike-solitaire', 'crokinole', 'mancala', 'crowflight', 'american-football', 'chess', 'who-found-biscuit', 'mini-golf', 'backgammon', 'upslope', 'branch-line'],
  turns: ['mancala', 'royal-game-of-ur', 'upslope', 'color-claim', 'four-in-a-row'],
  picker: ['royal-game-of-ur', 'mancala', 'four-in-a-row', 'upslope', 'color-claim', 'five-scales'],
  bubbles: ['chat1', 'chat2', 'pv-color-claim'],
  board: { take: 'online-a', from: 0.4, at: 4, crop: [0, 0.09, 1, 0.62] },
});

const shared = storeLineup('apple', native);
export const { stills, videos, device } = storefront({ ...shared, captures: { ...native, ...shared.captures }, imessage: IMESSAGE });
