// The parts and moves a mini view is made of.
import type { AnimalArt } from '../animals';
import type { Json, Move, ScenePaint, SceneShape, Seat, Settings } from '../api';
import type { FigureName } from '../figures';
import type { PlayingCard } from '../play/cards';
import type { Faces, Race } from '../play/dice';
import type { Domino } from '../play/dominoes';
import type { SummaryContext } from '../summary';
import type { Accent } from '../ui/pieces';
import type { Link, Places } from '../ui/points';
import type { PieceArt, WidgetBoard, WidgetCell, WidgetPiece } from '../widget';
import type { MiniAnswer, MiniDrafting } from './answer';
import type { MiniCues } from './areas';

/** The shape of the room a mini view fills. `watch` is a wrist, about half as wide. */
export type MiniRoom = 'square' | 'wide' | 'tall' | 'watch';

export interface MiniContext extends SummaryContext {
  /** The seat the player holds. */
  me: Seat;
  /** Whether `me` may move now. Moves returned otherwise are ignored. */
  myTurn: boolean;
  room: MiniRoom;
  /** True when `view` is the spectator's, as for a ranked match. Return something sensible. */
  watching: boolean;
  /** Whether this is a daily game. */
  daily: boolean;
  /**
   * What the player has set up so far under the view's `draft`, or undefined
   * before they change anything. Check its shape, since the full game writes it too.
   */
  draft?: any;
  /** True when voice control reads the view. Always true in a `voiceOnly` view. */
  voice?: boolean;
}

/** A small shared picture. */
export type MiniMark =
  | 'spade'
  | 'heart'
  | 'club'
  | 'diamond'
  | 'star'
  | 'crown'
  | 'flag'
  | 'check'
  | 'cross'
  | 'dot'
  | 'ring'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'plus'
  | 'minus'
  | 'lock'
  | 'coin'
  | 'flower';

/** A color that means just that color. It is drawn at full strength and named as written. */
export type MiniColor =
  'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'brown' | 'gray';

/** How a face, cell, or key is colored. A seat takes that seat's color. */
export type MiniTone =
  'light' | 'dark' | 'hold' | 'accent' | 'good' | 'bad' | 'quiet' | MiniColor | Seat;

/** What kind of action a move is, shown as an icon where the game isn't drawn. */
export type MiniIcon =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'move'
  | 'place'
  | 'attack'
  | 'defend'
  | 'card'
  | 'draw'
  | 'discard'
  | 'roll'
  | 'keep'
  | 'score'
  | 'bid'
  | 'pass'
  | 'challenge'
  | 'yes'
  | 'swap'
  | 'build'
  | 'word'
  | 'number'
  | 'choose'
  | 'undo';

/**
 * What something is in words, for screen readers and other ways of playing.
 * Later fields join these here. A plain string stands for `{ label }`.
 * Positions, directions, colors, card ranks, common aliases, and icons are
 * worked out, so give only what the drawing doesn't say. State facts the
 * player can see, never advice.
 */
export interface MiniA11y {
  /**
   * What it is, such as "Knight on f3", or what a move does, such as "Capture
   * their piece". Start a move with a verb and keep each move's label its own.
   */
  label?: string;
  /**
   * Up to 5 short facts about it, read after the label: what a move causes,
   * such as "extra turn", or how something looks, such as "red tower".
   * Empty and false entries are skipped.
   */
  about?: (string | false | null | undefined)[];
  /** Other names players use for it, such as "horse". Put shared ones in `things`. */
  aliases?: string[];
  /** The kind of action. Worked out from the label and the part when left out. */
  icon?: MiniIcon;
  /**
   * A rank, count, or number of points, so the highest and lowest of like
   * things can be found. Worked out for cards, dominoes, dice, and counts.
   */
  value?: number;
  /**
   * Why a move should be confirmed before it is played, such as "Ends today's
   * run". Up to 80 characters. Worked out for hints, restarts, resigning,
   * moves with `confirm`, and other costly moves when left out. `false` turns that off.
   */
  caution?: string | false;
  /** The name of an entry in the game's `things`, whose words this one adds to. */
  thing?: string;
}
export interface MiniDescribed {
  /**
   * Words for this, where what is drawn doesn't say enough. `{1}` names seat 1,
   * as in a prompt. Cards, dominoes, dice, and anything written name themselves.
   */
  a11y?: string | MiniA11y;
}

/**
 * A drawing by name: one in the mini view's `art`, a picture in the game's
 * `art/` folder, any drawing `Figure` knows, such as `'crown'` or `'fox'`, or
 * an animal in a mood: `'happy-fox'` or `'sad-fox'`. Give `{ name, tone }`
 * to fill a figure's body, an animal's fur, or the `currentColor` of an SVG
 * in `art/`, with that tone or with an exact color such as `'#d9a877'`.
 */
export type MiniArt =
  | FigureName
  | AnimalArt
  | (string & {})
  | { name: FigureName | AnimalArt | (string & {}); tone: MiniTone | `#${string}` };

/** A piece, as on a widget's board, or one of the shared marks. */
export interface MiniPiece extends Omit<WidgetPiece, 'tone' | 'art'>, MiniDescribed {
  /**
   * A drawing in place of the piece. A figure takes the piece's seat or tone.
   * A figure or a picture from `art/` shows the piece's `label` in its corner.
   */
  art?: MiniArt;
  tone?: WidgetPiece['tone'] | MiniColor;
  mark?: MiniMark;
}

/** A card or tile of a game's own deck. */
export interface MiniFace extends MiniDescribed {
  /** Up to 12 characters, such as "7" or "Crane". On a playing `card` it replaces the rank. */
  label?: string;
  /** A smaller line under the label or the playing `card`, up to 16 characters. */
  sub?: string;
  mark?: MiniMark;
  art?: MiniArt;
  /** Draws a domino. */
  domino?: Domino;
  /** Draws this playing card, for when other fields are needed too. */
  card?: PlayingCard;
  tone?: MiniTone;
  /** Draws the back of a card. */
  back?: boolean;
  /** Fades it. Cards of a hand that can't be played fade on their own. */
  dim?: boolean;
  /** Shows it chosen. */
  on?: boolean;
}

export type MiniCard = PlayingCard | MiniFace;

export interface MiniCell extends Omit<WidgetCell, 'tint' | 'piece'>, MiniDescribed {
  piece?: MiniPiece;
  /** A card filling the cell. */
  card?: MiniCard;
  tint?: MiniTone | 'accent';
  /** Up to 6 characters written in the cell, such as a digit or a clue. */
  text?: string;
  /** Up to 6 smaller characters in the corner, such as a cage sum. */
  note?: string;
  /** Writes `text` faintly, and fades `art`. */
  faint?: boolean;
  /**
   * A drawing on the cell itself, under any piece and `text`. A piece over it
   * is drawn smaller.
   */
  art?: MiniArt;
}

/** A board of cells, at most 12 each way. Targets are cell indexes. */
export interface MiniGrid extends Omit<WidgetBoard, 'cells'> {
  cells: (MiniCell | null)[];
  /** Turns the board around. */
  flip?: boolean;
  /** One number per cell. Thick lines divide cells of different regions. */
  regions?: number[];
  /** Clues outside the board, one per row or column. */
  clues?: { top?: string[]; left?: string[]; bottom?: string[]; right?: string[] };
  /** How wide cells are for their height, from 0.5 to 3. Defaults to 1. */
  wide?: number;
  /** Marks every cell that can be tapped. Off by default for one-tap moves. */
  marks?: boolean;
}

export interface MiniPlace extends MiniCell {
  /** How many pieces stand here. */
  count?: number;
  /** Draws no square or dot under the place. */
  bare?: boolean;
}

/**
 * Places joined by lines. Targets are place indexes, or `'track:e3'` for the
 * link at index 3 of `links`.
 */
export interface MiniTrack {
  places: Places;
  cells: (MiniPlace | null)[];
  links?: readonly Link[];
  /** For each link, the tone it is drawn in. Null leaves it faint. */
  drawn?: (MiniTone | null)[];
  /** Words for each link, where links can be tapped or mean something. */
  linkA11y?: (string | MiniA11y | null)[];
  /** `tiles` draws squares, `dots` small points, `none` only the pieces. Defaults to `tiles`. */
  look?: 'tiles' | 'dots' | 'none';
  flip?: boolean;
  /** Keeps the track upright even where turning it a quarter would make it larger. */
  upright?: boolean;
  accent?: Accent;
  /** Marks every place that can be tapped. On by default. */
  marks?: boolean;
}

/** The player's cards. Targets are indexes. */
export interface MiniHand {
  cards: MiniCard[];
  /** The most cards the hand holds, so its size stays steady. */
  most?: number;
  /** `tiles` draws squares. */
  look?: 'cards' | 'tiles';
}

export interface MiniPile extends MiniDescribed {
  /** Names the pile in targets. Defaults to its index. */
  id?: string;
  /** The card on top. Null draws an empty slot. */
  card?: MiniCard | null;
  /** Several cards side by side, or fanned downward with `fan`. */
  cards?: MiniCard[];
  fan?: boolean;
  /** How many cards the pile holds. */
  count?: number;
  /** Up to 16 characters under the pile. */
  label?: string;
  /** A number beside the pile, such as what it is worth. */
  value?: number | string;
  /** Whose pile this is. */
  seat?: Seat;
  /** Marks the pile that won. */
  won?: boolean;
  dim?: boolean;
}

/** Cards on the table. Targets are pile ids or indexes, or `'table:2.1'` for card 1 of pile 2. */
export interface MiniTable {
  piles?: MiniPile[];
  /** A trick, each card placed toward the seat that played it. Of several from one seat, the latest shows. */
  trick?: { seat: Seat; card: MiniCard }[];
  /** The seat that took the trick. */
  winner?: Seat;
  /** Something shown in the middle of a trick, such as its prize. */
  center?: MiniStat;
  /** `row` keeps piles in one line, `rows` gives each pile a line of its own. */
  look?: 'row' | 'rows' | 'spread';
  /** The most piles shown, so their size stays steady. */
  most?: number;
  /** The most cards in a pile. */
  deep?: number;
}

export interface MiniDice {
  dice?: number[];
  /** Shows the dice of a race, or its latest throw. */
  race?: Race;
  /** Defaults to six faces. `BINARY` draws lots. */
  faces?: Faces;
  look?: 'pips' | 'lots' | 'sticks' | 'numbers';
  /** The most dice shown, so their size stays steady. */
  most?: number;
  /** Indexes of dice shown chosen. */
  kept?: number[];
  /** Indexes of dice shown faded. */
  dim?: number[];
  /** Shows the total beside the dice. A number replaces the sum. */
  total?: boolean | number;
  seat?: Seat;
}

export interface MiniChoice extends MiniDescribed {
  /** Names the choice in targets. Defaults to its index. */
  id?: string;
  /** Up to 40 characters. */
  label: string;
  /** Up to 10 characters at the right, such as a score. */
  value?: number | string;
  /** Up to 40 characters under the label. */
  sub?: string;
  mark?: MiniMark;
  art?: MiniArt;
  seat?: Seat;
  /** The main action. */
  main?: boolean;
  on?: boolean;
  /** Choices without a move are faded on their own. */
  off?: boolean;
}

/**
 * Buttons. Targets are choice ids or indexes. With `tool`, choosing one only
 * changes the tool, and moves name the `tool` they belong to. With `range`,
 * one number is chosen and filled into `move`.
 */
export interface MiniChoices {
  items?: MiniChoice[];
  /** A switch between tools. The first is chosen at the start. */
  tool?: boolean;
  range?: MiniRange;
  look?: 'buttons' | 'chips' | 'list';
  /** Choices in a row. */
  cols?: number;
  /** The most choices shown, so the room for them stays steady. */
  most?: number;
}

export interface MiniRange extends MiniDescribed, MiniLater, MiniDrafting {
  min: number;
  max: number;
  step?: number;
  start?: number;
  /** Up to 20 characters. `{n}` stands for the number. */
  label?: string;
  /** Holds `MINI_INPUT` where the number goes. Give this or `draft`. */
  move?: MiniMoveCall;
}

export interface MiniStat extends MiniDescribed {
  /** Up to 16 characters. */
  label?: string;
  value?: number | string;
  /** Shown after the value as "/of", and the length of a meter or row of pips. */
  of?: number;
  look?: 'number' | 'pips' | 'meter' | 'prize';
  /** One tone for each pip. Null leaves it empty. */
  pips?: (MiniTone | null)[];
  tone?: MiniTone;
  mark?: MiniMark;
  /** A drawing in place of `mark`. It grows into spare room. */
  art?: MiniArt;
}

export interface MiniKey extends MiniDescribed {
  /** One to three characters. */
  key: string;
  /** Up to 3 characters under the key. */
  sub?: string;
  tone?: MiniTone;
  off?: boolean;
}

/**
 * Keys for entering text. A `rack` uses each key once. Without an `enter`
 * move, each key is a target of its own, named by its character as in `'keys:5'`.
 */
export interface MiniKeys {
  /** The keys in order, as a string of characters or a list. */
  keys?: string | (string | MiniKey)[];
  /** `letters` is a keyboard and `digits` a number pad. */
  layout?: 'rack' | 'letters' | 'digits' | 'pad';
  cols?: number;
  /** Hides the row that shows what was entered. */
  bare?: boolean;
  /** Text shown in the entry row while nothing can be entered. */
  shown?: string;
}

export interface MiniPlayer extends MiniDescribed {
  seat: Seat;
  /** Up to 12 characters under the player. */
  tag?: string;
  out?: boolean;
  on?: boolean;
}

/** Players to choose among. Targets are seats. */
export interface MiniRoster {
  players: (Seat | MiniPlayer)[];
  most?: number;
  /** `strip` is one slim row of marks and tags without names, for players who are only shown. */
  look?: 'strip';
}

/**
 * A scene's paint, a seat's color, a named color, the color of something
 * chosen, or an exact color such as `'#cfe2ff'` to match the game's art.
 */
export type MiniPaint = ScenePaint | Seat | 'hold' | 'bad' | 'good' | MiniColor | `#${string}`;

export type MiniShape =
  | (SceneShape extends infer S
      ? S extends unknown
        ? Omit<S, 'fill' | 'line'> & { fill?: MiniPaint; line?: MiniPaint }
        : never
      : never)
  | {
      /** A piece centered on `at`, `size` across. */
      piece: MiniPiece;
      at: [x: number, y: number];
      size: number;
    }
  | {
      /** A drawing centered on `at`, in a square `size` across. It is silent, so give a spot over it words. */
      art: MiniArt;
      at: [x: number, y: number];
      size: number;
      /** Fades it. */
      dim?: boolean;
    }
  | {
      /**
       * A card filling `r`. A spot over it speaks of the card and lights it when
       * chosen. Where a later card covers its lower part, the top stays readable.
       */
      card: MiniCard;
      r: [x: number, y: number, w: number, h: number];
    };

export interface MiniSpot extends MiniDescribed {
  id?: string;
  r: [x: number, y: number, w: number, h: number];
  /** May be left out over a card. */
  label?: string;
  round?: boolean;
}

/** A drawing of the game's own, with places to tap in the same units. */
export interface MiniScene {
  width: number;
  height: number;
  accent?: Accent;
  label?: string;
  shapes: MiniShape[];
  spots?: MiniSpot[];
}

export interface MiniGroupItem extends MiniDescribed {
  /** Up to 24 characters. */
  label: string | number;
  /** What goes into the move. Defaults to `label`. */
  value?: Json;
  /** Keeps it where it is. */
  fixed?: boolean;
}

export interface MiniGrouping extends MiniDescribed {
  /** Up to 16 characters beside the group. */
  label?: string;
  items: (string | number | MiniGroupItem)[];
}

/**
 * Things to sort into groups of fixed size, or to put in order within one
 * group. Tapping two of them swaps them. Targets are indexes counted across
 * the groups as first given.
 */
export interface MiniGroups {
  groups: MiniGrouping[];
  /** Whether order within a group matters. On by default for a single group. */
  ordered?: boolean;
  /**
   * Holds `MINI_INPUT` where the list of each group's values goes, `'$mini.1'`
   * for the values of group 1, or `'$mini.1.0'` for one of them. Without a move
   * the groups are only shown.
   */
  move?: MiniMoveCall;
  /**
   * Keeps each swap in the view's `draft` at once, in place of holding it until
   * `move` submits. Holds `MINI_INPUT` as `move` does, and `move` still submits.
   * Draw the groups from `ctx.draft`.
   */
  draft?: any;
  /** The words on the button that submits. Defaults to "Done". */
  label?: string;
  /** Submits only once something has changed. */
  change?: boolean;
  /** What submitting does, in words. */
  does?: string | MiniA11y;
}

/** `a11y` names the part, such as "Your hand" or "Discard pile". */
interface Common extends MiniDescribed {
  /** Names the part in targets. Defaults to its kind. */
  id?: string;
  /** Leaves the part out where room is short, and on a watch. */
  optional?: boolean;
  /** Draws a soft panel behind the part. */
  panel?: boolean;
  /**
   * `false` leaves out the directions worked out from where things are drawn,
   * such as "moves up" and "furthest forward", for a board drawn folded or
   * otherwise unlike the full game's.
   */
  directions?: false;
}

export type MiniPart = Common &
  (
    | { grid: MiniGrid }
    | { track: MiniTrack }
    | { hand: MiniHand }
    | { table: MiniTable }
    | { dice: MiniDice }
    | { choices: MiniChoices }
    | { stats: MiniStat[] }
    | { keys: MiniKeys }
    | { roster: MiniRoster }
    | { scene: MiniScene }
    | { groups: MiniGroups }
  );

/**
 * An index on the first part that isn't `stats`, or `'part:id'` such as
 * `'hand:3'`. `'menu'` puts a labeled move in the menu opened from the bar,
 * for side actions such as resigning that have no room beside a board.
 */
export type MiniTarget = number | string;

/** A move whose arguments may hold `MINI_INPUT`. */
export type MiniMoveCall = Move | readonly [string, any];

export interface MiniTap extends MiniDescribed {
  /** Applies this change to the draft at once by voice, as a step toward a move. */
  quick?: boolean;
  to?: MiniTarget;
  /** With `to`, the same as a path of two. */
  from?: MiniTarget;
  /** Targets tapped in turn. */
  path?: MiniTarget[];
  move?: Move;
  /** Opens the full game instead of moving. */
  open?: true;
  /** Replaces the view's `draft` with this instead of moving. */
  draft?: any;
  /**
   * What a change to the draft found out, such as "Try the jack of spades".
   * Voice control tells the player this in place of what was done.
   */
  news?: string;
  /**
   * Names this move when several share the same taps. To say what a move does
   * without drawing it, use `a11y`.
   */
  label?: string;
  mark?: MiniMark;
  /** A drawing beside the label in a menu, in place of `mark`. */
  art?: MiniArt;
  /**
   * What to do next once the first target is tapped. A list gives words after
   * each tap. Words after the last tap are the question its menu asks.
   */
  ask?: string | string[];
  /** Asks in a menu before moving, even when this is the only move here. */
  confirm?: boolean;
  /** Offered only while this tool is chosen. */
  tool?: string;
  unmarked?: boolean;
}

/** Input that waits for taps first, such as a card and then what to do with it. */
export interface MiniLater {
  /**
   * The target or path that opens this input. Several picks may share one, each
   * with its own button. While it is open, other moves wait.
   */
  after?: MiniTarget | MiniTarget[];
  /** Names the way in where other moves use the same taps. */
  via?: string;
  /** What to do once it is open. */
  ask?: string;
}

export type MiniSet = MiniDescribed & { set: MiniTarget[]; label?: string; move?: Move };

export interface MiniPick {
  pick: MiniDescribed &
    MiniLater &
    MiniDrafting & {
      /** What may be picked. Defaults to everything in the sets. */
      from?: MiniTarget[];
      min?: number;
      max?: number;
      /** The only sets allowed. Tapping adds or removes whatever reaches the nearest one. */
      sets?: MiniSet[];
      /**
       * Sets of a free pick worth offering outright where moves are listed, as by
       * voice. Left out, a few are worked out. An empty list offers none.
       */
      suggest?: MiniSet[];
      /** The target that submits, usually a choice. Without one, a button is added. */
      submit?: MiniTarget;
      /** Words on the submit button. `{n}` stands for how many are picked. */
      label?: string;
      /** Holds `MINI_INPUT` where the list of picked values goes. */
      move?: MiniMoveCall;
      /** The value each target in `from` stands for. Defaults to its index. */
      values?: Json[];
      /**
       * Groups of targets that are alike, such as dice showing the same face. Any
       * of a group may be picked in place of another that a set names.
       */
      alike?: MiniTarget[][];
      /** Picked at the start. */
      start?: MiniTarget[];
    };
}

export interface MiniEnter {
  enter: MiniDescribed &
    MiniDrafting & {
      /** The id of the keys part. Defaults to `keys`. */
      keys?: string;
      /** Most characters, and the number needed unless `min` is given. */
      length: number;
      min?: number;
      /** Each key may be used once. On by default for a rack. */
      once?: boolean;
      /** What `MINI_INPUT` becomes. Defaults to `text`. */
      as?: 'text' | 'lower' | 'upper' | 'number' | 'indexes';
      /** Give this or `draft`. */
      move?: MiniMoveCall;
      /** The target that submits. Without one, a button is added. */
      submit?: MiniTarget;
      /** The added button's words, or words for each length entered. */
      label?: string | string[];
      /** Submits as soon as `length` is reached. */
      auto?: boolean;
    };
}

/**
 * A move with no decision in it, played at once. In a match between people it
 * waits for a tap when it opens a turn, so it is also offered as a button.
 */
export interface MiniAuto extends MiniDescribed {
  auto: Move;
  /** The button's words. Defaults to "Roll" beside dice and "Continue" otherwise. */
  label?: string;
  /** A target that makes the move, in place of an added button. */
  to?: MiniTarget;
}

export type MiniMove = MiniTap | MiniPick | MiniEnter | MiniAuto | MiniAnswer;

/** A control beside a puzzle. */
export type MiniPuzzleTool = 'undo' | 'clear' | 'check' | 'hint';

/** How a puzzle's controls are offered. */
export interface MiniPuzzleOptions {
  /** Offers Start over in place of Clear, as `SheetControls` does. */
  reset?: boolean;
  /** Controls to leave out. Those the view's own moves offer are left out anyway. */
  without?: MiniPuzzleTool[];
  /** Targets that hold controls. The rest go in the menu. */
  at?: Partial<Record<MiniPuzzleTool, MiniTarget>>;
  /** Words of your own for a control. */
  says?: Partial<Record<MiniPuzzleTool, string | MiniA11y>>;
}

/**
 * The state of a `sheetPuzzle` or `stepPuzzle`, from which Undo, Clear, Check,
 * and Hint are offered. `miniSheet()` and `miniSteps()` make it.
 */
export interface MiniPuzzle extends MiniPuzzleOptions {
  /** The cells of a `sheetPuzzle`. Undo takes back the fills made here. */
  cells?: number[];
  fixed?: number[];
  /**
   * For a puzzle with rules of its own: what follows the cell in a fill for
   * each value, such as `[[0, 0], [1, 0]]`. Each changed cell then gets one fill.
   */
  fills?: Json[][];
  /** How many things the last check found wrong. */
  wrong?: number;
  /** What a check counts. Defaults to cells. */
  unit?: { one: string; many: string };
  /** How many steps of a `stepPuzzle` were taken. */
  steps?: number;
  /** Steps before this one stay, as in a puzzle of several rounds. */
  from?: number;
  hints?: number;
}

/**
 * `a11y` here sums up the position in a sentence or two: what just happened
 * and what the player has to do. Whose turn it is and the scores are added.
 */
export interface MiniView extends MiniDescribed {
  /**
   * What to do or what happened, up to 140 characters. `{1}` names seat 1,
   * `{1's}` says whose, and `{1:take|takes}` picks the verb that goes with that name.
   */
  prompt?: string;
  /**
   * The prompt in fewer words for a watch, up to 40 characters. About 30 fit
   * between two scores. Screen readers still hear `prompt`.
   */
  brief?: string;
  /** Defaults to the summary's board. */
  parts?: MiniPart[];
  moves?: MiniMove[];
  /** Each seat's score. Defaults to the summary's when `scored`. */
  scores?: number[];
  /** What the scores count, such as "points". Defaults to the summary's. */
  unit?: string;
  /** Shown in the bar of a solo game, such as "3/6". */
  score?: number | string;
  /** One piece that stands for each seat. */
  sides?: MiniPiece[];
  /** Hides the picture on a locked device. On by default with a hand. */
  private?: boolean;
  /**
   * Hints used so far in a puzzle ranked with `FASTEST_SOLVE`. While it is 0 in
   * a daily game, the moves `hint` and `check` ask first. Defaults to `hints`
   * in the state of a one-player game.
   */
  hints?: number;
  /** Adds a puzzle's Undo, Clear, Check, and Hint. See `miniSheet()` and `miniSteps()`. */
  puzzle?: MiniPuzzle;
  /**
   * Work the player sets up before moving, such as where ships go. It is the
   * draft the full game keeps with `useDraft(empty, key, name)`, so both show
   * the same. `ctx.draft` holds it and taps with `draft` change it. Without a
   * `key` it lasts until the next move. With one, it is also shown while the
   * player waits for their turn.
   */
  draft?: { name: string; key?: string | number };
  /**
   * What a move that led here did, such as "Found OTTER", when its label can't
   * say. Voice control tells the player the `says` of the move just played in
   * place of its label. Give an empty list before there is any, so that voice
   * control knows to look. `MINI_INPUT` in place of the argument stands for
   * any argument, as after a free answer.
   */
  news?: { move: Move; says: string }[];
  /** Data for the parts of voice control that read particular kinds of play. */
  cues?: MiniCues;
}

export interface Mini<V = any> {
  /**
   * Describes moves for voice control alone. The view is never drawn or
   * offered in widgets, may leave out `parts`, takes `answer` moves, and has
   * room for larger boards.
   */
  voiceOnly?: boolean;
  /** Drawings of your own. Names here come before pictures in `art/` and figures. */
  art?: Record<string, PieceArt>;
  /**
   * Words for kinds of pieces, places, and actions, written once. Name one
   * with `a11y: { thing }`. Pieces and cards drawn with `art` of that name,
   * and choices, piles, and spots with that `id`, use it on their own.
   */
  things?: Record<string, string | Omit<MiniA11y, 'thing'>>;
  /** Lower numbers come first when choosing a game. */
  order?: number;
  /** Shows the summary's scores in the bar. */
  scored?: boolean;
  /** Settings every game against computers starts with. */
  settings?: Settings;
  /** Seats in a game against computers. Defaults to 2, or the nearest the game allows. */
  players?: number;
  accent?: Accent;
  /**
   * Lines kept for the prompt, so the layout holds still. Defaults to 1. With 0,
   * a two-player game shows the prompt in the bar.
   */
  lines?: 0 | 1 | 2 | 3;
  /**
   * The game's place in the watch's list, lower first and apart from `order`.
   * `false` keeps it off watches. Either way a trial decides whether the game
   * suits a watch, and games without a place follow those with one.
   */
  watch?: boolean | number;
  /**
   * `false` keeps this view out of link previews, which then show the summary's
   * board or the scores. Otherwise a trial decides whether it reads well there.
   */
  preview?: false;
  view(view: V, ctx: MiniContext): MiniView;
}
