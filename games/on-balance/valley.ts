// The ways across the valley and the reasons scouts give for taking them.
export interface Route {
  name: string;
  /** Reasons worth 1, 2, and 3. */
  why: [string[], string[], string[]];
}

export const ROUTES: Route[] = [
  {
    name: 'Ford',
    why: [
      ['Gravel underfoot', 'A rope spans it', 'Short way over', 'Gentle near bank'],
      ['The current is slow', 'Fresh hoofprints', 'Posts mark the line', 'Water below the knee'],
      ['The water is low', 'Carts crossed today', 'A firm stone bed', 'The river has dropped'],
    ],
  },
  {
    name: 'Ridge',
    why: [
      ['A view ahead', 'Cairns mark it', 'Dry underfoot', 'The wind has eased'],
      ['An even climb', 'Mule trains use it', 'No loose rock', 'Clear skies above'],
      ['High above the flood', 'A wide, level track', 'Solid rock throughout', 'The pass is open'],
    ],
  },
  {
    name: 'Bridge',
    why: [
      ['Railings still hold', 'The quickest way', 'Recently patched', 'Lamps at each end'],
      ['Sound planking', 'A keeper on duty', 'Tested this week', 'Room for a cart'],
      ['Built of thick oak', 'Wagons cross daily', 'New stone piers', 'Rated for heavy loads'],
    ],
  },
  {
    name: 'Ferry',
    why: [
      ['The dock is near', 'Spare oars aboard', 'A short hop over', 'Sheltered landing'],
      ['A sturdy cable', 'Room for everyone', 'A seasoned pilot', 'Runs every hour'],
      ['The ferry is waiting', 'Calm, deep water', 'A brand-new hull', 'Built to carry wagons'],
    ],
  },
  {
    name: 'Marsh',
    why: [
      ['Out of the wind', 'Flat all the way', 'Reeds mark the way', 'Herons wade calmly'],
      ['Firm peat below', 'A local offered help', 'Drier than last week', 'Planks on soft spots'],
      ['A new boardwalk', 'Drained this spring', 'Cattle graze across it', 'Dry in the middle'],
    ],
  },
  {
    name: 'Woods',
    why: [
      ['Cover from the rain', 'A gentle slope', 'Trees to tie off to', 'Birdsong ahead'],
      ['Marked with blazes', 'A woodcutter nearby', 'Packed earth path', 'Few fallen branches'],
      ['An old logging road', 'Cleared last week', 'Rangers patrol it', 'Wide and well drained'],
    ],
  },
  {
    name: 'Mill',
    why: [
      ['A barn for shelter', 'Lamps on the lane', 'Mostly downhill', 'A well in the yard'],
      ['The gate is open', 'Fresh cart tracks', 'Help close at hand', 'The wheel is turning'],
      ['A paved lane', 'The sluice is shut', 'The miller is sure', 'Grain wagons use it'],
    ],
  },
  {
    name: 'Causeway',
    why: [
      ['Dead straight', 'Posts on the edge', 'No hills at all', 'Easy to spot'],
      ['Freshly graveled', 'Low tide for hours', 'Side walls intact', 'Crews inspected it'],
      ['High above the water', 'Newly reinforced', 'Wide enough for two', 'Never once flooded'],
    ],
  },
  {
    name: 'Gorge',
    why: [
      ['A hidden shortcut', 'Shade all the way', 'Quiet and still', 'Handholds in the rock'],
      ['A shallow stream', 'Ropes fixed in place', 'No rockfall lately', 'A sandy floor'],
      ['The streambed is dry', 'Steps cut in stone', 'A broad, high ledge', 'Surveyed as safe'],
    ],
  },
  {
    name: 'Meadow',
    why: [
      ['Open and bright', 'Soft, level ground', 'Easy to turn back', 'Short grass'],
      ['Gates left open', 'Hay stacked dry', 'A worn footpath', 'Ditches are bridged'],
      ['High, dry pasture', 'A farm track through', 'Shepherds trust it', 'Herds crossed today'],
    ],
  },
];

/** Reasons that fit any route, once a route's own run out. */
const ANY: [string[], string[], string[]] = [
  [
    'Looks passable',
    'On the old map',
    'Fairly direct',
    'Quiet so far',
    'Worth a try',
    'Not far off',
  ],
  [
    'Scouts like it',
    'Used last spring',
    'Good footing',
    'Steady going',
    'Locals suggest it',
    'Clear on the map',
  ],
  [
    'The safest bet',
    'Proven in floods',
    'Open end to end',
    'Checked at dawn',
    'Ideal for carts',
    'Trusted for years',
  ],
];

/** How many phrases belong to the route itself. */
export const OWN = 4;

/** The words of phrase `k` for a route and a value. */
export function phrase(route: number, value: number, k: number) {
  const own = ROUTES[route].why[value - 1];
  if (k < own.length) return own[k];
  const any = ANY[value - 1];
  return any[(k - own.length) % any.length];
}
