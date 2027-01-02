import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Trick } from './cards';
import { RING_MOST, ring } from './ring';

const hands = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `P${i}` }));

describe('wider tricks', () => {
  it('gives each seat its own place, the viewer in the near row', () => {
    for (let n = 5; n <= RING_MOST; n++) {
      const places = ring(n)!;
      expect(places).toHaveLength(n);
      expect(places[0].row).toBe(2);
      for (const row of [1, 2]) {
        const cols = places.filter((p) => p.row === row).map((p) => p.col);
        cols.sort((a, b) => a - b);
        for (let i = 1; i < cols.length; i++) expect(cols[i] - cols[i - 1]).toBe(2);
      }
    }
    expect(ring(4)).toBeUndefined();
    expect(ring(RING_MOST + 1)).toBeUndefined();
  });

  it('arranges seven seats and marks the next', () => {
    const html = renderToStaticMarkup(
      <Trick plays={[{ seat: 0, card: 'AS' }]} turn={1} hands={hands(7)} />,
    );
    expect(html).toContain('data-sides="7"');
    expect(html).toContain('data-wait');
    expect(html).not.toContain('data-deep');
  });

  it('keeps several cards of a seat in one place', () => {
    const plays = [
      { seat: 0, card: '9S' as const },
      { seat: 1, card: '9H' as const },
      { seat: 0, card: '7C' as const },
    ];
    const html = renderToStaticMarkup(<Trick plays={plays} winner={0} hands={hands(2)} />);
    expect(html.match(/data-played/g)).toHaveLength(2);
    expect(html).toContain('data-deep');
    expect(html).toContain('P0: Seven of clubs, wins');
    expect(html).toContain('"P0: Nine of spades"');
  });

  it('marks no winner in a tie', () => {
    const plays = [
      { seat: 0, card: '9S' as const },
      { seat: 1, card: '9H' as const },
    ];
    const html = renderToStaticMarkup(<Trick plays={plays} tied hands={hands(2)} />);
    expect(html.match(/data-lost/g)).toHaveLength(2);
  });
});
