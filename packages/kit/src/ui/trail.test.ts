import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { type Route, TrailLayer, trailShares } from './trail';

const draw = (route: Route, flip = false) =>
  [...trailShares([route], 4, 16, flip)].map(([i, svg]) => [i, renderToStaticMarkup(svg)] as const);

describe('trails', () => {
  it('fills in the cells between two ends', () => {
    expect(draw({ cells: [0, 2, 10] }).map(([i]) => i)).toEqual([0, 1, 2, 6, 10]);
  });

  it('stops where a route leaves its row and column', () => {
    expect(draw({ cells: [0, 1, 6] }).map(([i]) => i)).toEqual([0, 1]);
    expect(draw({ cells: [3] })).toEqual([]);
  });

  it('marks the stops of a plain list of cells', () => {
    const dots = draw([0, 2, 6]).filter(([, html]) => html.includes('<circle'));
    expect(dots.map(([i]) => i)).toEqual([0, 2]);
  });

  it('labels the middle once', () => {
    const tags = draw({ cells: [0, 2], label: 7 }).filter(([, html]) => html.includes('>7<'));
    expect(tags.map(([i]) => i)).toEqual([1]);
  });

  it('keeps clear of its ends and points the other way on a flipped board', () => {
    const shares = draw({ cells: [0, 3], inset: 0.6, arrow: true });
    expect(shares.map(([i]) => i)).toEqual([1, 2]);
    expect(shares[1][1]).toContain('M0.9 0.5L');
    expect(draw({ cells: [0, 1] }, true)[0][1]).toContain('M0.5 0.5L-0.005 0.5');
  });

  it('draws routes in any direction over clear cells', () => {
    const html = renderToStaticMarkup(
      createElement(TrailLayer, {
        routes: [[0, 1], { cells: [0, 1], arrow: true, label: 2 }],
        x: [0, 2],
        y: [0, 0],
        width: 4,
        height: 1,
      }),
    );
    expect(html).toContain('z-trail-faint');
    expect(html).toContain('M2 0L');
    expect(html).toContain('>2<');
  });
});
