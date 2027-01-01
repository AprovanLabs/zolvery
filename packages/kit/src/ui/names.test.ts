import { describe, expect, it } from 'vitest';
import { awaited, besideName, countNames, judgeNames, onceEach, spareNames } from './names';

const names = ['Bot', 'Bot 2', 'Ada (A)'];
const spare = (t: string) => spareNames(t, names, () => true);

describe('waiting lines', () => {
  it('leave out the name the seats show', () => {
    expect(spare('Bot is playing…')).toBe('Waiting…');
    expect(spare('Bot 2 is thinking...')).toBe('Thinking…');
    expect(spare('Check! Ada (A) is choosing a color…')).toBe('Check! Choosing a color…');
    expect(spare('Bot leads…')).toBe('Leading…');
    expect(spare('Order sent. Waiting for Bot…')).toBe('Order sent. Waiting…');
    expect(spare('Waiting for Bot to choose…')).toBe('Waiting…');
    expect(spare('Waiting for Bot, Bot 2 and Ada (A)…')).toBe('Waiting for the others…');
    expect(awaited('Waiting for Bot and Bot 2…', names)).toEqual(['Bot', 'Bot 2']);
  });

  it('keep names the seats do not show and other sentences', () => {
    expect(spareNames('Bot is playing…', names, () => false)).toBe('Bot is playing…');
    expect(spareNames('Bot is playing…', names)).toBe('Bot is playing…');
    for (const t of ['Waiting for 3 players…', 'Bot offers a double…', 'Bot is ahead.', ''])
      expect(spare(t)).toBe(t);
  });
});

describe('repeated names', () => {
  it('are said once', () => {
    expect(onceEach('Bot took 8. Bot wins 4 points. Your turn.', names)).toBe(
      'Bot took 8 and wins 4 points. Your turn.',
    );
    expect(onceEach('Bot took the 6. Bot is playing…', names)).toBe(
      'Bot took the 6 and is playing…',
    );
    expect(onceEach("You took 9 and Bot got 6. Bot's clubs busted.", names)).toBe(
      'You took 9 and Bot got 6. Their clubs busted.',
    );
  });

  it('stay where joining would mislead', () => {
    for (const t of [
      'Bot took 8. Bot 2 wins.',
      "Bot took 8. Bot's turn.",
      'Bot beat Bot 2. Bot’s turn ends.',
      "Bot beat Bot 2. Bot's hand is empty.",
      'Bot took 8, 9, and 10. Bot wins.',
      'Bot took 8. Bot and Bot 2 win.',
    ])
      expect(onceEach(t, names)).toBe(t);
  });
});

it('counts whole names', () => {
  expect([...countNames('Bot 2 and Bot and Both', names)]).toEqual([
    ['Bot 2', 1],
    ['Bot', 1],
  ]);
});

it('takes the name off a tag', () => {
  expect(besideName('Bot 2', names)).toBe('');
  expect(besideName('Bot +8', names)).toBe('+8');
  expect(besideName("Bot's crib", names)).toBe('Crib');
  expect(besideName('Partner', names)).toBeNull();
});

it('reports a name repeated in the body', () => {
  expect(judgeNames('Bot took 8. You win. You lead.', ['You', 'Bot'])).toBeNull();
  expect(judgeNames('Bot took 8.\nCards Bot has left', ['You', 'Bot'])).toContain(
    '"Bot" is named 2 times',
  );
});
