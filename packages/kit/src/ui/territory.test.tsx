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

it('draws a territory map as a grid', () => {
  const html = renderToStaticMarkup(
    <Grid map={map} cell={(i) => ({ seat: i % 2, mark: i ? undefined : 'ring' })} />,
  );
  expect(html).toContain('data-map');
  expect(html).toContain(map.territories[0].name);
  expect(html.match(/z-terr-face/g)).toHaveLength(20);
});
