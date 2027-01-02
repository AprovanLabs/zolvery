// Everything a plan can give: features a player has or lacks, and allowances of
// some amount. Enforcement, plan settings, the plans page, and every offer to
// upgrade follow this one list. Entries appear in the order plans list them.

/** A number of something, or null for no limit. */
export type Limit = number | null;
/** Whether a feature is included, or how much of an allowance. */
export type Granted = boolean | Limit;

/** Names of icons the website draws for entitlements. */
export type EntitlementIcon =
  | 'play'
  | 'clock'
  | 'download'
  | 'mic'
  | 'people'
  | 'shield'
  | 'trophy'
  | 'hourglass'
  | 'heart'
  | 'person'
  | 'spark'
  | 'edit';

/**
 * How players hear about an entitlement. In any of these, `{plan}` is "Zolvery Pro",
 * `{amount}` is "10 games a day", `{count}` is "10 games", `{n}` is "10", and
 * `{had}` is what the player has now.
 */
interface Words {
  /** Its name in a comparison of plans. */
  label: string;
  icon: EntitlementIcon;
  /** What it is good for, in a sentence or two. */
  about: string;
  /** How a plan that adds it puts it. Defaults to `label`, or to `{amount}`. */
  title?: string;
  /** How the free plan puts what it has. Defaults to `{amount}`. */
  free?: string;
  /** Offers the plan that gives more. */
  upsell?: string;
}

interface Common extends Words {
  /** Applies wherever paid plans do. Others apply only in the places plan settings name. */
  everywhere?: true;
  /** Several players share it, so it waits until paid plans are on for everyone. */
  shared?: true;
  /** Offered only once a server feature provides it. */
  provided?: true;
  /** Given only along with this other entitlement. */
  needs?: string;
  /** Shown as part of the entitlement it needs. */
  within?: true;
  /** Left out of comparisons of plans. */
  quiet?: true;
  /** Only adults may use it. */
  adults?: true;
  /** Makers have all of it for their own games. */
  makers?: true;
}

/** Something a plan includes or doesn't. */
export interface FeatureSpec extends Common {
  kind: 'feature';
  /** Whether free, pro, and max include it by default. */
  grants: readonly [boolean, boolean, boolean];
}

/** An amount of something a plan gives. */
export interface AllowanceSpec extends Common {
  kind: 'allowance';
  grants: readonly [Limit, Limit, Limit];
  /** What is counted, for one and for many. */
  unit: readonly [string, string];
  /** How often it renews. Without it, the amount is held at once. */
  per?: 'day' | 'month';
  /** The least and most settings may give. */
  least: number;
  most: number;
  /** Settings may give no limit. */
  open?: true;
  /** What applies while paid plans don't. Defaults to no limit. */
  usual?: number;
  /** Only paid plans may have any. */
  paid?: true;
  /** Having any of it opens something, so a plan that first gives some is offered as that. */
  opens?: true;
  /** What a player does with one, as in "You can start 2 more games today." */
  verb?: string;
  /** Why no more is left. */
  full?: string;
  /** Words for no limit: in a comparison, as a title, about it, and as an offer. */
  all?: { cell?: string; title?: string; about?: string; upsell?: string };
  /** How a comparison shows an amount. Defaults to `{n}`. */
  cell?: string;
}

export type EntitlementSpec = FeatureSpec | AllowanceSpec;

const feature = (
  grants: FeatureSpec['grants'],
  s: Omit<FeatureSpec, 'kind' | 'grants'>,
): FeatureSpec => ({ kind: 'feature', grants, ...s });
const allowance = (
  grants: AllowanceSpec['grants'],
  s: Omit<AllowanceSpec, 'kind' | 'grants'>,
): AllowanceSpec => ({ kind: 'allowance', grants, ...s });

const EVERYONE = [true, true, true] as const;
const PAID = [false, true, true] as const;

export const ENTITLEMENTS = {
  /** Different games one player may start in a day. Playing one again is free. */
  'games.daily': allowance([null, null, null], {
    unit: ['game', 'games'],
    per: 'day',
    least: 1,
    most: 200,
    open: true,
    verb: 'start',
    label: 'Games a day',
    icon: 'play',
    about: 'Play up to {n} different games a day. Your plan gives {had}.',
    full: "You've played today's {count}. You can keep playing them, and start others tomorrow.",
    upsell: 'With {plan}, you get {amount}.',
    all: {
      title: 'Unlimited gameplay',
      about: 'Play as many different games as you like, every day.',
      upsell: 'With {plan}, you can play as many games as you like.',
    },
  }),
  /** Past days of a game open to play. */
  'archive.days': allowance([7, null, null], {
    unit: ['day', 'days'],
    least: 0,
    most: 3650,
    open: true,
    everywhere: true,
    makers: true,
    label: 'Puzzle archive',
    icon: 'clock',
    cell: 'Latest {count}',
    title: '{count} of past puzzles',
    free: 'The last {count} in the archive',
    about: 'Catch up on daily puzzles from the last {count}.',
    upsell: 'With {plan}, you can play the last {count}.',
    all: {
      cell: 'Full archive',
      title: 'The full archive',
      about: 'Catch up on any past daily puzzle, whenever you like.',
      upsell: 'Earlier days come with {plan}.',
    },
  }),
  /** Keeping games on this device and playing them without a connection. */
  'game.offline': feature(EVERYONE, {
    label: 'Offline play',
    icon: 'download',
    title: 'Play offline',
    about: 'Save games to your device and play on a plane, a train, or anywhere else.',
  }),
  /** Games kept for good on one device. */
  'game.saved': allowance([20, 20, 20], {
    unit: ['saved game', 'saved games'],
    least: 2,
    most: 50,
    usual: 20,
    needs: 'game.offline',
    verb: 'keep',
    label: 'Games saved offline',
    icon: 'download',
    title: 'Save {n} games offline',
    about: 'Choose which games stay on your device for good.',
    full: 'You can keep {n} games. Remove one first.',
  }),
  /** Playing by voice. */
  'voice.play': feature(EVERYONE, {
    provided: true,
    label: 'Voice control',
    icon: 'mic',
    title: 'Play by voice',
    about: 'Say the move you want in your own words.',
  }),
  'voice.commands': allowance([1500, 1500, 1500], {
    unit: ['voice command', 'voice commands'],
    per: 'day',
    least: 1,
    most: 3000,
    usual: 1500,
    needs: 'voice.play',
    verb: 'use',
    label: 'Voice commands a day',
    icon: 'mic',
    about: 'Say your moves in your own words. Simple commands such as "cancel" don\'t count.',
    full: "You've used today's {count}. More are available tomorrow.",
  }),
  /** Moving around the app by voice. */
  'voice.navigate': feature(EVERYONE, {
    provided: true,
    needs: 'voice.play',
    label: 'Voice navigation',
    icon: 'mic',
    title: 'Navigate by voice',
    about: 'Move around Zolvery by speaking.',
  }),
  /** Looking for other players to be seated with. */
  'table.seek': feature(EVERYONE, {
    provided: true,
    label: 'Find players',
    icon: 'people',
    about: 'Get matched with other players when nobody you know is around.',
    upsell: 'Finding players comes with {plan}.',
  }),
  'table.matched': allowance([null, null, null], {
    unit: ['matched game', 'matched games'],
    per: 'day',
    least: 1,
    most: 200,
    open: true,
    needs: 'table.seek',
    label: 'Matched games a day',
    icon: 'people',
    about: 'Counted when you are seated with new players.',
    full: "You've played today's {count}. You can find more players tomorrow.",
    all: { about: 'Get matched with new players as often as you like.' },
  }),
  /** Having Zolvery's server run one's casual tables and keep their secrets, and staying off direct connections. */
  'table.private': feature(PAID, {
    everywhere: true,
    shared: true,
    label: 'Private tables',
    icon: 'shield',
    about:
      "Tables you open run on Zolvery's server, keeping hidden cards and IP addresses private. At other tables you can hide your own.",
    upsell: 'Private tables come with {plan}.',
  }),
  /** Server-run matches at tables the player opened. */
  'table.matches': allowance([20, 100, 100], {
    unit: ['online game', 'online games'],
    per: 'day',
    least: 1,
    most: 10_000,
    open: true,
    everywhere: true,
    shared: true,
    verb: 'start',
    label: 'Hosted online games a day',
    icon: 'trophy',
    title: 'Host {amount}',
    about: 'Counted when you start a ranked or unhurried game. Joining one is always free.',
    full: "You've started all of today's games that Zolvery runs. More are available tomorrow.",
    upsell: 'With {plan}, you can start {n} a day.',
    all: { title: 'Unlimited hosted games', upsell: "With {plan}, there's no daily limit." },
  }),
  /** Unhurried tables one player is at. */
  'table.unhurried': allowance([20, 20, 20], {
    unit: ['turn-based game', 'turn-based games'],
    least: 1,
    most: 60,
    usual: 20,
    everywhere: true,
    shared: true,
    verb: 'keep',
    label: 'Turn-based games at once',
    icon: 'hourglass',
    title: '{count} at once',
    about: 'Keep more games going with friends over days.',
    full: 'You have {count} going. Finish or leave one first.',
    upsell: 'With {plan}, you can keep {count} going at once.',
  }),
  /** Ranked solo matches and replays the player starts. Today's dailies don't count. */
  'match.ranked': allowance([100, 300, 300], {
    unit: ['ranked game or replay', 'ranked games and replays'],
    per: 'day',
    least: 1,
    most: 10_000,
    open: true,
    everywhere: true,
    quiet: true,
    verb: 'start',
    label: 'Ranked games a day',
    icon: 'trophy',
    about: 'Counted when you start a ranked game or replay a past day.',
    full: "You've started as many games as you can today. Come back tomorrow.",
    all: { upsell: 'With {plan}, you can play as many ranked games and replays as you like.' },
  }),
  'game.favorites': allowance([200, 200, 200], {
    unit: ['favorite', 'favorites'],
    least: 1,
    most: 200,
    usual: 200,
    verb: 'keep',
    label: 'Favorite games',
    icon: 'heart',
    about: 'Keep the games you love in one list.',
    full: 'You can keep up to {count}. Remove one to add another.',
    upsell: 'With {plan}, you can keep {count}.',
  }),
  /** Uploading a profile picture. Removing one is always open. */
  'account.photo': feature(EVERYONE, {
    label: 'Profile picture',
    icon: 'person',
    title: 'Your own profile picture',
    about: 'Show a picture of your choice to the people you play with.',
    upsell: 'A profile picture of your own comes with {plan}.',
  }),
  /** AI credits given each month for making games and daily puzzles. Unused ones expire. */
  'ai.credits': allowance([0, 0, 500], {
    unit: ['AI credit', 'AI credits'],
    per: 'month',
    least: 0,
    most: 5000,
    opens: true,
    paid: true,
    everywhere: true,
    provided: true,
    adults: true,
    verb: 'use',
    label: 'AI credits a month',
    icon: 'spark',
    title: 'Make your own games with AI',
    about:
      'Describe a game and AI builds it for you. {count} a month, up to {ai.daily} a day. Adults only.',
    upsell: 'Making games with AI comes with {plan}.',
  }),
  /** The most AI credits one account may spend in a day. */
  'ai.daily': allowance([150, 150, 150], {
    unit: ['AI credit', 'AI credits'],
    per: 'day',
    least: 1,
    most: 2000,
    needs: 'ai.credits',
    within: true,
    verb: 'use',
    label: 'AI credits a day',
    icon: 'spark',
    about: 'The most AI credits you can use in one day.',
    full: "You've reached today's limit of {n} credits. It renews tomorrow.",
  }),
  /** Drafts kept by an account without an invitation to make games. */
  'ai.drafts': allowance([20, 20, 20], {
    unit: ['draft', 'drafts'],
    least: 1,
    most: 50,
    usual: 20,
    needs: 'ai.credits',
    verb: 'keep',
    label: 'Game drafts',
    icon: 'edit',
    about: 'Room for the games you are working on.',
    full: 'You can keep at most {n} games',
    upsell: 'With {plan}, you can keep {count}.',
  }),
} satisfies Record<string, EntitlementSpec>;
