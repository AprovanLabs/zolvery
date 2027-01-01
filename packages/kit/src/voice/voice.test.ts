import { describe, expect, it } from 'vitest';
import {
  deciderOf,
  describeChoice,
  distinctLabels,
  fixedCommand,
  gate,
  isFinal,
  nthChoice,
  pastTense,
  questionsFor,
  readAsk,
  readDecision,
  readScores,
  scoresFrom,
  spokenEntry,
  spokenNumber,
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
    expect(isFinal('Resign')).toBe(true);
    expect(isFinal('Quitclaim')).toBe(false);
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
});
