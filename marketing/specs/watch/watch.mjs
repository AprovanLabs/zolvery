// Demos of the Apple Watch app. `apps/ios/scripts/watch.sh capture` records what these need.
// `pnpm marketing render watch --captures apps/ios/out/watch` renders them.
import { wrist, watch, top, post, fitted, col } from '../../compose/index.mjs';

const row = (src, shots, w) => fitted(shots.map(([s, label]) => col(watch(src(s), w), label)).join(''), 'gap:90px;padding:24px');

export const { videos, stills, device } = wrist({
  captures: {
    'clip-four': 'Four in a Row, aiming with the Digital Crown and winning.',
    'clip-three': 'Tic Tac Toe, won in three taps.',
    'clip-list': 'Back from Four in a Row to the list, then into Tic Tac Toe.',
    'clip-ones-and-fives': 'Three moves of Ones and Fives.',
    'clip-royal-game-of-ur': 'Three moves of the Royal Game of Ur.',
    'clip-match': 'A Four in a Row match with a friend.',
    crown: 'Four in a Row with a column aimed at.',
    'ones-and-fives': 'Ones and Fives, a few moves in.',
    'royal-game-of-ur': 'The Royal Game of Ur, a few moves in.',
    won: 'A won game of Tic Tac Toe.',
    matches: 'The list with two matches.',
  },
  videos: {
    demo: {
      music: 'kitchen-table',
      scenes: [
        { shot: 'clip-four', head: 'Turn the crown to pick a column', from: 'tap3-1.6', to: 'won+1.2', speed: 1.25, sound: 'drop' },
        { shot: 'clip-ones-and-fives', head: 'Bank your points or roll again', from: 'tap-0.4', to: 'settled2+0.5', speed: 1.1, sound: 'roll', optional: true },
        { shot: 'clip-royal-game-of-ur', head: 'A 4,500-year-old race on your wrist', from: 'tap-0.4', to: 'settled2+0.5', speed: 1.1, sound: 'clack', optional: true },
        { shot: 'clip-list', head: 'Pick another game', from: 'back-0.2', to: 'open+1.1' },
        { shot: 'clip-three', head: 'Finish a game in a minute', from: 'tap-0.4', to: 'won+1.2', speed: 1.2, enter: 'stay' },
        { shot: 'clip-match', head: 'Take your turn with a friend', from: 0.3, to: 'turn+1', sound: 'drop' },
      ],
    },
  },
  stills: {
    overview: { shots: ['matches', 'crown', 'won'], more: ['ones-and-fives', 'royal-game-of-ur'], make: (src, has) => top({ w: 1600, h: 900, size: 60, head: 'Quick games on your Apple Watch',
      body: row(src, [['matches', 'See whose turn it is'],
        has('ones-and-fives') ? ['ones-and-fives', 'Bank your points'] : ['crown', 'Aim with the crown'],
        has('royal-game-of-ur') ? ['royal-game-of-ur', 'Race your pieces home'] : ['won', 'Win in a minute']], 380) }) },
    post: { shots: ['crown'], make: (src) => post({ head: 'Quick games on your Apple Watch', foot: 'Free. No ads.',
      body: fitted(watch(src('crown'), 560), 'padding:40px') }) },
  },
});
