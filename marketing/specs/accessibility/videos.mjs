// A game of chess played by voice, with each spoken command captioned.
import { clip, cover } from '../../compose/index.mjs';

// For the model's makers: each command beside the probabilities their model gave.
// Voice navigation is on the website alone, so the ending shows no store badges.
const showcase = {
  w: 1920, h: 1080, music: 'morning-crossword', mix: { music: 0.22, fx: 0.6 }, stores: 'off', transition: 'push',
  scores: {
    title: 'Jev’s probabilities', local: 'Matched on your device',
    verdicts: { 'Make the best move for me': 'It won’t pick a move for you' },
    names: {
      'Move the piece on middle square 2 to middle square 4, the safe rosette': 'Move to the safe rosette',
      'Enter a piece to square 2': 'Enter a new piece',
      'Move the piece on middle square 4 to middle square 7 and capture': 'Capture their piece',
      'Move the piece on square 3 to middle square 2': 'Move into the middle row',
      'Move the piece on square 4 to middle square 3': 'Move off the rosette',
      'Move B1, white knight to C3': 'Knight to c3',
      'Move G1, white knight to F3': 'Knight to f3',
      Board: 'Board games',
    },
  },
  end: { head: 'Play by voice', sub: 'Free with an account. No ads.' },
};
const part = (take, o) => ({ ...clip(take), size: 84, ...o });


export const videos = {
  'jev-showcase': () => ({
    ...showcase,
    scenes: [
      part('showcase-ur', { head: 'Say your move in your own words' }),
      part('showcase-chess', { head: 'Pick one when it could be two' }),
      part('showcase-around', { to: 'home-12', head: 'Describe the move you want', heads: [['best', 'Do the thinking yourself']] }),
      part('showcase-around', { from: 'home-12', to: 'sow-12', enter: 'stay', kicker: 'Voice navigation on the website', head: 'Find your next game out loud' }),
      part('showcase-around', { from: 'sow-12', enter: 'stay', slug: 'mancala', name: 'Mancala', head: 'Keep playing by voice' }),
    ],
  }),
  'voice-demo': () => ({
    w: 1520, h: 1080, music: 'sunday-porch', mix: { music: 0.22, fx: 0.6 }, stores: 'off',
    scenes: [{
      ...clip('voice-chess'), kicker: 'Voice control',
      head: 'Say your moves',
      heads: [['ask', 'Choose when it isn’t sure'], ['stop', 'Stop a move before it plays']],
    }],
    end: { head: 'Play by voice', sub: 'Free with an account. No ads.' },
  }),
};
/** The same footage without the end card, for places that take no video. */
export const gifs = { 'voice-demo': { from: 'voice-demo', body: true, speed: 1, width: 960 } };
export const stills = {
  'jev-showcase-cover': () => cover({ ...showcase, scenes: [part('showcase-chess', { kicker: 'Voice control with Jev', head: 'Play games by saying your moves', size: 88 })] }, 'askr+36'),
};
