// Every sound a game can play. Names describe the sound, so any game can use them.

/** What the kit plays by itself: touches, pieces, cards, dice, answers, and results. */
export type CoreSound =
  | 'tap'
  | 'place'
  | 'take'
  | 'flip'
  | 'hit'
  | 'bump'
  | 'drop'
  | 'card'
  | 'deal'
  | 'sweep'
  | 'roll'
  | 'good'
  | 'bad'
  | 'nope'
  | 'turn'
  | 'tick'
  | 'go'
  | 'end'
  | 'win'
  | 'lose'
  | 'draw';

/** Knocks and hits of different weights and materials. */
export type KnockSound =
  | 'knock'
  | 'knockLight'
  | 'knockHeavy'
  | 'clack'
  | 'clink'
  | 'clank'
  | 'tok'
  | 'thud'
  | 'slam'
  | 'smack'
  | 'crack'
  | 'thunk'
  | 'click'
  | 'crash'
  | 'clatter'
  | 'stack'
  | 'coin'
  | 'coins';

/** Bounces, springs, hops, steps, pops, and water. */
export type BounceSound =
  | 'bounce'
  | 'bounceLight'
  | 'bounceHeavy'
  | 'settle'
  | 'boing'
  | 'twang'
  | 'jump'
  | 'land'
  | 'step'
  | 'pop'
  | 'plop'
  | 'drip'
  | 'splash'
  | 'snap'
  | 'clap'
  | 'puff';

/** Slides, scrapes, strokes, and things rolling or spinning to a stop. */
export type SlideSound =
  | 'slide'
  | 'slideLong'
  | 'glide'
  | 'push'
  | 'scrape'
  | 'skid'
  | 'brush'
  | 'scribble'
  | 'erase'
  | 'creak'
  | 'rollAlong'
  | 'spin'
  | 'crank';

/** Movement through the air. */
export type WhooshSound = 'whoosh' | 'swish' | 'throw' | 'flutter' | 'rise' | 'fall';

/** More for cards, dice, pages, and boxes. */
export type TableSound = 'shuffle' | 'fan' | 'page' | 'shake' | 'rattle' | 'open' | 'close';

/** Notes, chimes, and short melodies for rewards and surprises. */
export type ChimeSound =
  | 'note'
  | 'pluck'
  | 'chime'
  | 'ding'
  | 'collect'
  | 'bonus'
  | 'sparkle'
  | 'jingle'
  | 'reveal'
  | 'alert'
  | 'oops'
  | 'powerUp'
  | 'powerDown'
  | 'gong';

/** Drums, whistles, applause, and scoring. */
export type DrumSound =
  'drum' | 'drumHigh' | 'drumLow' | 'drumroll' | 'whistle' | 'toot' | 'cheer' | 'score';

/** Sounds that go on for as long as something moves. */
export type LoopSound =
  'rolling' | 'sliding' | 'gliding' | 'rumbling' | 'whirring' | 'ticking' | 'shaking' | 'drumming';

/** The name of a sound in the kit. */
export type Sound =
  | CoreSound
  | KnockSound
  | BounceSound
  | SlideSound
  | WhooshSound
  | TableSound
  | ChimeSound
  | DrumSound;

/** What pieces sound like. `wood` is usual, and `soft` is felt, cloth, or foam. */
export type Material = 'wood' | 'glass' | 'stone' | 'metal' | 'paper' | 'soft';
