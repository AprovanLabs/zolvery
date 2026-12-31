import { describe, expect, it } from 'vitest';
import { judgeWords } from '../view/shift';
import { holdHeight, SLACK_HELD } from './steady';

describe('held heights', () => {
  it('keeps the tallest height a part has had', () => {
    expect(holdHeight(0, 120)).toBe(120);
    expect(holdHeight(200, 120)).toBe(200);
    expect(holdHeight(120, 200)).toBe(200);
  });

  it('lets go when a part moves on to a much smaller phase', () => {
    expect(holdHeight(400, 400 - SLACK_HELD)).toBe(400);
    expect(holdHeight(400, 100)).toBe(100);
  });
});

describe('readable text', () => {
  const w = (text: string, size = 14, cut = 0) => ({ text, size, cut });

  it('passes ordinary text and tiny marks', () => {
    expect(judgeWords([w('Choose a card'), w('x2', 8), w('Fits', 14, 2)])).toBeNull();
  });

  it('reports text too small to read', () => {
    expect(judgeWords([w('Three cards left', 8)])).toContain(
      'only 8px, such as "Three cards left"',
    );
  });

  it('reports text that is cut off', () => {
    expect(judgeWords([w('A long sentence', 14, 40)])).toContain('"A long sentence" is cut off');
  });
});
