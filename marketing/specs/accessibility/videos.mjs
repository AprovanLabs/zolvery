// A game of chess played by voice, with each spoken command captioned.
import { clip } from '../../compose/index.mjs';

export const videos = {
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
