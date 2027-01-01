import { describe, expect, it } from 'vitest';
import { placeTags, type TagSpot } from './tags';

const spot = (x: number, y: number, w = 90): TagSpot => ({ x, y, r: 20, w, h: 20 });

function apart(spots: TagSpot[]) {
  const at = placeTags(spots, [960, 560]);
  for (let i = 0; i < spots.length; i++)
    for (let j = i + 1; j < spots.length; j++) {
      const a = at[i]!;
      const b = at[j]!;
      const clear =
        Math.abs(a.x - b.x) >= (spots[i].w + spots[j].w) / 2 ||
        Math.abs(a.y - b.y) >= (spots[i].h + spots[j].h) / 2;
      expect(clear).toBe(true);
    }
  return at;
}

describe('tags', () => {
  it('sit above a figure standing alone', () => {
    const [a, b] = placeTags([spot(400, 300), spot(100, 100, 0)]);
    expect(a!.x).toBe(400);
    expect(a!.y).toBeLessThan(280);
    expect(b).toBeNull();
  });

  it('keep apart in a crowd', () => {
    apart([spot(400, 300), spot(440, 300)]);
    apart([
      spot(400, 300),
      spot(440, 300),
      spot(480, 300),
      spot(400, 340),
      spot(440, 340),
      spot(480, 340),
    ]);
    apart([spot(25, 25), spot(65, 25), spot(25, 65), spot(65, 65)]);
  });

  it('stay inside the picture', () => {
    const [a] = placeTags([spot(25, 25)], [960, 560]);
    expect(a!.x).toBeGreaterThanOrEqual(45);
    expect(a!.y).toBeGreaterThan(45);
  });

  it('hold their place once moved', () => {
    const [a] = placeTags([{ ...spot(400, 300), was: 1 }]);
    expect(a!.slot).toBe(1);
    const [b] = placeTags([{ ...spot(400, 300), was: 10 }]);
    expect(b!.slot).toBe(0);
  });
});
