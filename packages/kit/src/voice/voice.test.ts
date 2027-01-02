import { describe, expect, it } from 'vitest';
import {
  deciderOf,
  describeChoice,
  distinctLabels,
  donePicking,
  fixedCommand,
  gameWords,
  gate,
  joinOnce,
  mentionsGame,
  nthChoice,
  pastTense,
  questionsFor,
  readAsk,
  readDecision,
  readScores,
  scoresFrom,
  singular,
  spokenEntry,
  spokenNumber,
  spokenPicks,
  strayEntry,
  VOICE_LIMITS,
} from '.';

describe('deciding', () => {
  it('plays, asks, or drops by confidence', () => {
    expect(gate({ choices: [0.05, 0.9], none: 0.05, sure: 0.9, icon: 'roll' })).toEqual({
      kind: 'go',
      pick: 1,
      icon: 'roll',
    });
    expect(gate({ choices: [0.05, 0.9], none: 0.05, sure: 0.2 })).toEqual({
      kind: 'ask',
      options: [1],
    });
    expect(gate({ choices: [0.2, 0.3, 0.25, 0.15, 0.1], none: 0 })).toEqual({
      kind: 'ask',
      options: [1, 2, 0],
    });
    expect(gate({ choices: [0.3, 0.2], none: 0.4 })).toEqual({ kind: 'ask', options: [0, 1] });
    expect(gate({ choices: [0.3], none: 0.7 })).toEqual({ kind: 'miss' });
    expect(gate({ choices: [0.02], none: 0.98 })).toEqual({ kind: 'miss', aside: true });
    expect(gate({ choices: [0.2, 0.05], none: 0.1 })).toEqual({ kind: 'miss' });
  });

  it('refuses scores and decisions that do not fit', async () => {
    expect(readScores({ choices: [1], none: 0 }, 2)).toBeNull();
    expect(readScores({ choices: [2, 0], none: 0 }, 2)).toBeNull();
    expect(readScores({ choices: [1, 0], none: 0, icon: 'nope' }, 2)).toEqual({
      choices: [1, 0],
      none: 0,
    });
    expect(readDecision({ kind: 'go', pick: 2 }, 2)).toBeNull();
    expect(readDecision({ kind: 'miss', aside: true }, 2)).toEqual({ kind: 'miss', aside: true });
    expect(readDecision({ kind: 'miss', aside: 'yes' }, 2)).toEqual({ kind: 'miss' });
    expect(readDecision({ kind: 'ask', options: [] }, 2)).toBeNull();
    expect(readDecision({ kind: 'go', pick: 1, icon: 'up' }, 2)).toEqual({
      kind: 'go',
      pick: 1,
      icon: 'up',
    });
    const ask = { heard: 'roll', game: 'Dice', choices: ['Roll'] };
    await expect(
      deciderOf({ score: async () => ({ choices: [1], none: 0 }) })(ask),
    ).resolves.toEqual({ kind: 'go', pick: 0 });
    await expect(
      deciderOf({ score: async () => ({ choices: [], none: 0 }) })(ask),
    ).rejects.toThrow();
  });

  it('bounds an ask', () => {
    expect(readAsk({ heard: ' ', choices: ['a'] })).toBeNull();
    expect(readAsk({ heard: 'a', choices: [] })).toBeNull();
    expect(readAsk({ heard: 'a', choices: [3] })).toBeNull();
    expect(readAsk({ heard: 'a', choices: Array(VOICE_LIMITS.choices + 1).fill('a') })).toBeNull();
    const big = readAsk({
      heard: `go\n${'x'.repeat(500)}`,
      choices: Array(100).fill('y'.repeat(1000)),
    })!;
    expect(big.heard).toHaveLength(VOICE_LIMITS.heard);
    expect(big.heard.startsWith('go x')).toBe(true);
    expect(big.choices.join('').length).toBeLessThanOrEqual(VOICE_LIMITS.total);
  });

  it('cuts facts before other names', () => {
    const long = describeChoice({
      label: 'Roll',
      derived: Array.from({ length: 40 }, (_, i) => `fact number ${i}`),
      aliases: ['throw', 'toss'],
    });
    const [c] = readAsk({ heard: 'a', choices: [long] })!.choices;
    expect(c.length).toBeLessThanOrEqual(VOICE_LIMITS.choice);
    expect(c).toMatch(/^Roll \(fact number 0; .*; fact number \d+; also said: throw, toss\)$/);
  });

  it('speaks the decisions format', () => {
    const q = questionsFor({ heard: 'roll', game: 'Dice', choices: ['Roll', 'Bank'] });
    expect(Object.keys(q.questions.move.criteria)).toEqual(['m0', 'm1', 'none']);
    expect(q.state).toEqual({ game: 'Dice', heard: 'roll' });
    expect(
      scoresFrom(
        {
          move: { choice: 'm1', probabilities: { m1: 0.9, none: 0.1 } },
          sure: { noul: 0.8 },
          icon: { choice: 'score' },
        },
        2,
      ),
    ).toEqual({ choices: [0, 0.9], none: 0.1, sure: 0.8, icon: 'score' });
    expect(scoresFrom({ move: { choice: 'none' } }, 1)).toEqual({ choices: [0], none: 1 });
    expect(scoresFrom({}, 1)).toBeNull();
  });
});

describe('words', () => {
  it('knows fixed commands', () => {
    expect(fixedCommand('No, no, cancel that.')).toBe('cancel');
    expect(fixedCommand('Yeah')).toBe('confirm');
    expect(fixedCommand('What can I say?')).toBe('help');
    expect(fixedCommand('Stop listening')).toBe('pause');
    expect(fixedCommand('Undo')).toBe('undo');
    expect(fixedCommand('no, play the king')).toBeNull();
    expect(nthChoice('The second one.', 3)).toBe(1);
    expect(nthChoice('number 3', 2)).toBe(-1);
  });

  it('writes choices', () => {
    expect(describeChoice({ label: 'Roll', about: ['risky'], aliases: ['throw'] })).toBe(
      'Roll (risky; also said: throw)',
    );
    expect(
      distinctLabels([
        { label: 'Move', derived: ['left'] },
        { label: 'Move', derived: ['right'] },
        { label: 'Pass' },
      ]),
    ).toEqual(['Move (left)', 'Move (right)', 'Pass']);
    expect(pastTense('Keep 5 and roll 2')).toBe('Kept 5 and rolled 2');
    expect(pastTense('Knight to f3')).toBe('Knight moved to f3');
    expect(pastTense('Hearts')).toBe('Hearts');
    expect(pastTense('Send the owl home')).toBe('Sent the owl home');
    expect(pastTense('Flag row 7')).toBe('Flagged row 7');
    expect(pastTense('Multiply 7 by 4')).toBe('Multiplied 7 by 4');
    expect(pastTense('Submit')).toBe('Submitted');
  });

  it('mends small slips', () => {
    expect(singular('takes back 1 points')).toBe('takes back 1 point');
    expect(singular('1 choices, 1 free pieces, 1 dice left')).toBe(
      '1 choice, 1 free piece, 1 die left',
    );
    expect(singular('11 points, 2.1 points, Player 1 points')).toBe(
      '11 points, 2.1 points, Player 1 points',
    );
    expect(joinOnce(['Round 2. Find a word', 'round 2', 'Hit?'])).toBe(
      'Round 2. Find a word. Hit?',
    );
  });

  it('reads numbers', () => {
    expect(spokenNumber('bid 250')).toBe(250);
    expect(spokenNumber('two hundred and fifty')).toBe(250);
    expect(spokenNumber('a hundred')).toBe(100);
    expect(spokenNumber('1,200 please')).toBe(1200);
    expect(spokenNumber('forty two')).toBe(42);
    expect(spokenNumber('lots')).toBeNull();
  });

  it('reads entries', () => {
    const digits = { keys: [...'1234567890'], min: 4, max: 4, once: true };
    expect(spokenEntry('1, 2, 3, 4.', digits)).toEqual([...'1234']);
    expect(spokenEntry('try 4821', digits)).toEqual([...'4821']);
    expect(spokenEntry('one two for eight', digits)).toEqual([...'1248']);
    expect(spokenEntry('1123', digits)).toBeNull();
    expect(spokenEntry('123', digits)).toBeNull();
    const letters = { keys: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], min: 5, max: 5 };
    expect(spokenEntry('Crane.', letters)).toEqual([...'CRANE']);
    expect(spokenEntry('I guess c r a n e', letters)).toEqual([...'CRANE']);
    expect(spokenEntry('what is going on here', letters)).toBeNull();
  });

  it('counts each tile of a rack', () => {
    const rack = { keys: [...'ETLTSR'], min: 3, max: 6, once: true };
    expect(spokenEntry('street', { ...rack, keys: [...'ETRTSE'] })).toEqual([...'STREET']);
    expect(spokenEntry('test', rack)).toEqual([...'TEST']);
    expect(spokenEntry('tree', rack)).toBeNull();
  });

  it('reads past filler words', () => {
    const letters = { keys: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], min: 3, max: 3 };
    for (const t of [
      "I'm thinking bed",
      'bed I think',
      "I think it's bed",
      'maybe bed',
      'Is it bed?',
      "I'd say bed, probably",
      'my guess is bed',
    ])
      expect(spokenEntry(t, letters), t).toEqual([...'BED']);
    expect(spokenEntry('can I get a clue', letters)).toBeNull();
    expect(spokenEntry('I give up', letters)).toBeNull();
    expect(spokenEntry('maybe', { ...letters, max: 5 })).toEqual([...'MAYBE']);
  });

  it('reads years', () => {
    const year = { keys: [...'1234567890'], min: 1, max: 4 };
    const read = (t: string) => spokenEntry(t, year)?.join('') ?? null;
    expect(read('1994 I think')).toBe('1994');
    expect(read('around 1995 maybe')).toBe('1995');
    expect(read('nineteen ninety four')).toBe('1994');
    expect(read('nineteen oh five')).toBe('1905');
    expect(read('twenty twenty')).toBe('2020');
    expect(read('two thousand and five')).toBe('2005');
    expect(read('eighteen hundred')).toBe('1800');
    expect(read('1950 or so, I guess')).toBe('1950');
    expect(read('no idea, 1990')).toBe('1990');
    expect(read('one nine nine four')).toBe('1994');
    for (const t of [
      'give me 2 minutes',
      'let me think for twenty seconds',
      'hold on one second',
      'what year was that',
      'wait 5',
      '2 minutes',
    ])
      expect(read(t), t).toBeNull();
  });

  it('reads several picks at once', () => {
    const of = (...l: string[]) => l.map((label) => ({ label }));
    const states = of('Tennessee', 'Florida', 'Minnesota', 'New York', 'New Jersey');
    expect(spokenPicks('Florida and Minnesota', states)).toEqual([1, 2]);
    expect(spokenPicks("I'll take florida", states)).toEqual([1]);
    expect(spokenPicks('New York, New Jersey', states)).toEqual([3, 4]);
    expect(spokenPicks('new', states)).toBeNull();
    expect(spokenPicks('the sunshine state', states)).toBeNull();
    expect(spokenPicks("let's pick", states)).toBeNull();

    const hand = of(
      'Ace of spades',
      'Ace of diamonds',
      'Two of hearts',
      'Three of hearts',
      'Three of clubs',
      'Six of clubs',
      'Six of hearts',
      'Seven of spades',
    );
    const also = ['Play cards as aces', 'play', 'lay down', 'bluff'];
    expect(spokenPicks('two aces', hand, also)).toEqual([0, 1]);
    expect(spokenPicks('play both aces', hand, also)).toEqual([0, 1]);
    expect(spokenPicks('the three and the seven', hand, also)).toEqual([3, 7]);
    expect(spokenPicks('a pair of sixes', hand, also)).toEqual([5, 6]);
    expect(spokenPicks('2 threes as aces', hand, also)).toEqual([3, 4]);
    expect(spokenPicks('three of clubs and the ace of diamonds', hand, also)).toEqual([4, 1]);
    expect(spokenPicks('all my aces', hand, also)).toEqual([0, 1]);
    expect(spokenPicks('three aces', hand, also)).toBeNull();
    expect(spokenPicks('play cards', hand, also)).toBeNull();
    expect(spokenPicks('I doubt it', hand, also)).toBeNull();
    expect(donePicking("That's it.")).toBe(true);
    expect(donePicking('play them')).toBe(true);
    expect(donePicking('play the ace')).toBe(false);
  });
});

describe('talk in the room', () => {
  const words = gameWords(['Crazy Eights', 'Play Eight of spades (calls hearts)', 'Your turn']);

  it('tells words for the game from other talk', () => {
    for (const t of ['the spade', 'eights', 'go with that one', 'push it forward', 'the third'])
      expect(mentionsGame(t, words), t).toBe(true);
    for (const t of ['babe can you grab the door', 'I never thought I would see you again'])
      expect(mentionsGame(t, words), t).toBe(false);
  });

  it('doubts entries that could be stray talk', () => {
    expect(strayEntry('I bid forty five', true)).toBe(false);
    expect(strayEntry("I'll be there in five minutes", true)).toBe(true);
    expect(strayEntry('crane', false)).toBe(true);
    expect(strayEntry('guess crane', false)).toBe(false);
  });
});
