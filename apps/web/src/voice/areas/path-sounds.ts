// Words speech recognition mixes up, and other ways it writes them.

const GROUPS = `
ad add|air heir|aisle isle|aloud allowed|altar alter|arc ark|ate eight|aunt ant|ball bawl
band banned|bard barred|bare bear|base bass|beat beet|bell belle|berry bury|billed build
blew blue|boar bore|board bored|born borne|brake break|bread bred|brows browse|buy bye
cache cash|cannon canon|cede seed|cell sell|cent sent scent|cereal serial|cheap cheep
chews choose|chilly chili|chord cord|cite site sight|clause claws|coarse course
colonel kernel|complement compliment|council counsel|creak creek|cruise crews|cue queue
currant current|days daze|dear deer|desert dessert|dew due|die dye|discreet discrete
doe dough|dual duel|earn urn|faint feint|fair fare|faze phase|feat feet|find fined|fir fur
flair flare|flea flee|flew flu|flour flower|for four fore|fore four|forth fourth|foul fowl
gait gate|genes jeans|gilt guilt|gnu knew new|grate great|grays graze|groan grown
guessed guest|guise guys|hail hale|hair hare|hall haul|hangar hanger|hay hey|heal heel
hear here|heard herd|hew hue|higher hire|him hymn|hoard horde|hoarse horse|hoes hose
hole whole|hour our|idle idol|inn in|knave nave|knead need|knew new|knight night|knit nit
knot not|know no|lacks lax|lain lane|laps lapse|lead led|leak leek|lessen lesson|liar lyre
links lynx|load lode|loan lone|locks lox|loot lute|made maid|mail male|main mane|maize maze
marshal martial|matte mat|meat meet|medal meddle|might mite|mince mints|mind mined
miner minor|missed mist|moan mown|mode mowed|moose mousse|morn mourn|muscle mussel
naval navel|nay neigh|none nun|oar ore|ode owed|one won|packed pact|pail pale|pain pane
pair pare pear|pare pear|passed past|patience patients|pause paws|peace piece|peak peek
peal peel|pedal peddle|peer pier|pistil pistol|plaice place|plain plane|pleas please
plum plumb|pole poll|poor pour pore|pour poor|praise prays preys|pray prey
presence presents|prince prints|profit prophet|quarts quartz|rack wrack|rain reign rein
rains reins reigns|raise rays|rap wrap|rapt wrapped|read reed|real reel|reed read
reign rain|retch wretch|right write rite|ring wring|road rode rowed|roe row|role roll
root route|rose rows|rote wrote|rung wrung|rye wry|sail sale|saver savor|scene seen
scent sent|sea see|seam seem|serf surf|sew sow|shear sheer|shoe shoo|side sighed
slay sleigh|sloe slow|soar sore|sole soul|some sum|son sun|stair stare|stake steak
stationary stationery|stayed staid|steal steel|straight strait|suede swayed|suite sweet
tacks tax|tail tale|taught taut|tea tee|teem team|tense tents|their there|threw through
throne thrown|thyme time|tic tick|tide tied|timber timbre|toad towed|toe tow|tracked tract
troop troupe|two too|vain vane vein|vane vein|vial vile|wail whale|waist waste|wait weight
waive wave|ware wear|ware wear where|warn worn|way weigh|weak week|weather whether
which witch|whine wine|wood would|yoke yolk|your yore
`.replace(/\n/g, '|');

const ALIKE = new Map<string, string[]>();
for (const group of GROUPS.split('|')) {
  const ws = group.trim().split(' ').filter(Boolean);
  for (const w of ws) {
    const had = ALIKE.get(w) ?? [];
    for (const o of ws) if (o !== w && !had.includes(o)) had.push(o);
    ALIKE.set(w, had);
  }
}

const NUMBERS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' ',
  );
const TENS: Record<string, string> = {
  30: 'thirty',
  40: 'forty',
  50: 'fifty',
  60: 'sixty',
  70: 'seventy',
  80: 'eighty',
  90: 'ninety',
  100: 'hundred',
  1000: 'thousand',
  '1st': 'first',
  '2nd': 'second',
  '3rd': 'third',
  '4th': 'fourth',
  '5th': 'fifth',
  '6th': 'sixth',
  '7th': 'seventh',
  '8th': 'eighth',
  '9th': 'ninth',
  '10th': 'tenth',
};

/** The word that digits such as "8" or "2nd" stand for, or the token itself. */
export const spelledOut = (w: string) =>
  /^\d{1,2}$/.test(w) && +w <= 20 ? NUMBERS[+w] : Object.hasOwn(TENS, w) ? TENS[w] : w;

/** Other spellings of what was heard. */
export const alike = (w: string): string[] => ALIKE.get(w) ?? [];
