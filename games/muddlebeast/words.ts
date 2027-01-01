import type { Trait } from './traits';

/** Words for names that suit each trait: [describing words, creature words]. */
export const WORDS: Record<Trait, [string[], string[]]> = {
  steady: [
    ['Stout', 'Immovable', 'Rooted'],
    ['Anchorlump', 'Plodstone', 'Sitfast'],
  ],
  fly: [
    ['Lofty', 'Fluttering', 'Airborne'],
    ['Flapwing', 'Skywobble', 'Updrafter'],
  ],
  swim: [
    ['Soggy', 'Rippling', 'Briny'],
    ['Paddlemunk', 'Sploshfin', 'Gurglefin'],
  ],
  warm: [
    ['Toasty', 'Woolly', 'Bundled'],
    ['Mufflepuff', 'Hearthmole', 'Fuzzbun'],
  ],
  cool: [
    ['Breezy', 'Chilly', 'Unbothered'],
    ['Shadewaddle', 'Chillopod', 'Fannifer'],
  ],
  dry: [
    ['Crisp', 'Fussy', 'Waterproof'],
    ['Drizzleproof', 'Brollyback', 'Puddleskip'],
  ],
  see: [
    ['Watchful', 'Squinting', 'Wide-eyed'],
    ['Gawkle', 'Peepalong', 'Lookabout'],
  ],
  glow: [
    ['Gleaming', 'Luminous', 'Sparkling'],
    ['Glowbug', 'Wickwhistle', 'Shimmeroo'],
  ],
  sneak: [
    ['Sly', 'Lurking', 'Whispering'],
    ['Slinkabout', 'Hushfoot', 'Duskmole'],
  ],
  tough: [
    ['Gruff', 'Knobbly', 'Armored'],
    ['Bonkback', 'Clankhorn', 'Grumblump'],
  ],
  reach: [
    ['Lanky', 'Towering', 'Stretchy'],
    ['Ganglefoot', 'Highreach', 'Longneckle'],
  ],
  quick: [
    ['Zippy', 'Hasty', 'Whizzing'],
    ['Scamperoo', 'Zoomtail', 'Dashwhistle'],
  ],
  carry: [
    ['Laden', 'Helpful', 'Overpacked'],
    ['Lugabout', 'Packmole', 'Haulabear'],
  ],
  loud: [
    ['Booming', 'Rowdy', 'Honking'],
    ['Bellowbug', 'Honkadoo', 'Racketail'],
  ],
  charm: [
    ['Dapper', 'Splendid', 'Fancy'],
    ['Strutling', 'Preenback', 'Dandimole'],
  ],
  dig: [
    ['Muddy', 'Burrowing', 'Scruffy'],
    ['Burrowby', 'Scrabblenose', 'Tunnellum'],
  ],
  grab: [
    ['Clasping', 'Grasping', 'Surefooted'],
    ['Clutchling', 'Gripwhistle', 'Holdfast'],
  ],
  sniff: [
    ['Curious', 'Snuffling', 'Inquisitive'],
    ['Snifflewhisk', 'Whiffhound', 'Noselby'],
  ],
  cozy: [
    ['Drowsy', 'Cuddly', 'Dozing'],
    ['Snoozle', 'Napwaddle', 'Pillowmunk'],
  ],
};

/** Words that fit any creature. */
export const ANY_WORDS: [string[], string[]] = [
  [
    'Bashful',
    'Bewildered',
    'Pompous',
    'Wobbly',
    'Speckled',
    'Reluctant',
    'Jolly',
    'Puzzled',
    'Majestic',
    'Lopsided',
    'Earnest',
    'Mischievous',
    'Dignified',
    'Bumbling',
    'Solemn',
    'Cheerful',
    'Suspicious',
    'Hopeful',
    'Peculiar',
    'Gallant',
  ],
  [
    'Wumple',
    'Bogglehop',
    'Snorkelby',
    'Fiddlemunk',
    'Grubblenose',
    'Muddlehop',
    'Quibblefoot',
    'Bumblenook',
    'Wobbleton',
    'Snufflepod',
    'Doodlewump',
    'Flummox',
    'Gobbleroo',
    'Puddlewink',
    'Noodleback',
    'Thimbletoes',
    'Crumpetail',
    'Hodgepodge',
    'Biscuitby',
    'Mumblewug',
  ],
];
