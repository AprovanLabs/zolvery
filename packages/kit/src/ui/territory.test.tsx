import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { territoryMap } from '../play/territory';
import { chance } from '../runtime/chance';
import { Grid } from './grid';
import { territoryAt, territoryLayout } from './territory';

const map = territoryMap(chance('7'.padStart(64, '0')), { count: 20, shape: 'islands' });

it('lays out a territory map either way round', () => {
  const flat = territoryLayout(map);
  const turned = territoryLayout(map, true);
  expect(turned.width).toBe(flat.height);
  expect(territoryLayout(JSON.parse(JSON.stringify(map)))).toBe(flat);
  for (const l of [flat, turned, territoryLayout(map, false, true)])
    l.x.forEach((x, i) => {
      expect(territoryAt(l, x, l.y[i])).toBe(i);
    });
  expect(flat.crossings).not.toBe('');
});

it("keeps a symmetric map's lower half at the bottom when turned", () => {
  for (let k = 1; k <= 6; k++) {
    const m = territoryMap(chance(String(k).padStart(64, '0')), {
      count: 20,
      shape: 'isthmus',
      symmetry: 'half-turn',
    });
    const tilt = (flip: boolean) => {
      const l = territoryLayout(m, true, flip);
      return m.half!.reduce((n, i) => {
        const j = m.twins![i];
        return n + l.y[i] - l.y[j] + (l.x[j] - l.x[i]) * 0.25;
      }, 0);
    };
    expect(tilt(false)).toBeGreaterThanOrEqual(0);
    expect(tilt(true)).toBeLessThanOrEqual(0);
  }
});

it('draws a territory map as a grid', () => {
  const html = renderToStaticMarkup(
    <Grid map={map} cell={(i) => ({ seat: i % 2, mark: i ? undefined : 'ring' })} />,
  );
  expect(html).toContain('data-map');
  expect(html).toContain(map.territories[0].name);
  expect(html.match(/z-terr-face/g)).toHaveLength(20);
});
