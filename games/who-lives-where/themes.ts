// The neighborhoods that take turns, each with its own cast.

export interface Theme {
  id: string;
  name: string;
  /** What one home is called. */
  home: string;
  /** What the second row holds, one and many. */
  thing: [string, string];
  people: string[];
  things: string[];
  /** How a resident has a thing, and how they don't: "keeps", "doesn't keep". */
  has: [string, string];
}

const words = (s: string) => s.split(' ');

// Within a theme every name starts with its own letter, so one key picks it.
export const THEMES: Theme[] = [
  {
    id: 'lane',
    name: 'Clover Lane',
    home: 'house',
    thing: ['pet', 'pets'],
    people: words('Ada Ben Eli Gwen Hugo Ivy Jo Kit Lena Nora Omar Sol Wes Yara'),
    things: words('cat dog fish mouse parrot rabbit turtle'),
    has: ['keeps', "doesn't keep"],
  },
  {
    id: 'farm',
    name: 'Barley Row',
    home: 'barn',
    thing: ['animal', 'animals'],
    people: words('Abe Bram Esme Finn Ivo Jed Kira Mae Nell Otis Rosa Tess Vik Walt'),
    things: words('cow duck goat hen llama pig sheep'),
    has: ['raises', "doesn't raise"],
  },
  {
    id: 'harbor',
    name: 'Gull Harbor',
    home: 'boat',
    thing: ['sea friend', 'sea friends'],
    people: words('Arlo Bea Dov Edie Fern Gus Hal Ines Kai Mira Nico Rhea Tove'),
    things: words('crab jellyfish lobster octopus puffin seal whale'),
    has: ['sails with', "doesn't sail with"],
  },
  {
    id: 'garden',
    name: 'Thistle Walk',
    home: 'cottage',
    thing: ['plant', 'plants'],
    people: words('Amos Enzo Gia Hana Ike Jude Kofi Mo Nia Opal Pia Vera Wim'),
    things: words('bonsai cactus daisy fern lemon rose tulip'),
    has: ['grows', "doesn't grow"],
  },
  {
    id: 'ridge',
    name: 'Frost Ridge',
    home: 'cabin',
    thing: ['animal', 'animals'],
    people: words('Aksel Cleo Eero Greta Isla Juno Lars Nils Sana Tilda Vera Wynn Yuki'),
    things: words('bear deer fox hare moose owl penguin'),
    has: ['looks after', "doesn't look after"],
  },
];

export const themeOf = (id: string): Theme | undefined => THEMES.find((t) => t.id === id);
