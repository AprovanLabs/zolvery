import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Dice } from './dice';
import { Grid } from './grid';
import { hexToward } from './hex';
import { type Places, placesLayout, placesRoute } from './points';

describe('placesLayout', () => {
  const track: Places = {
    width: 4,
    height: 3,
    at: [
      [3, 2],
      [3, 1],
      [1.5, 1],
    ],
  };

  it('reads from the top left and steers by direction', () => {
    const l = placesLayout(track);
    expect(l.order).toEqual([2, 1, 0]);
    expect(hexToward(l, 0, [-1, 0], () => true)).toBe(1);
    expect(hexToward(l, 1, [0, -1], () => true)).toBe(2);
    expect(placesLayout(track)).toBe(l);
  });

  it('turns around', () => {
    const l = placesLayout(track, true);
    expect([l.x[0], l.y[0]]).toEqual([1, 1]);
    expect(l.order).toEqual([0, 1, 2]);
  });
});

it('draws a board of places with its ground', () => {
  const html = renderToStaticMarkup(
    <Grid
      places={{
        width: 3,
        height: 2,
        at: [
          [1, 1],
          [2, 1],
        ],
      }}
      points={[[0, 1]]}
      ground={<circle r={0.5} />}
      cell={() => ({})}
    />,
  );
  expect(html).toContain('data-places');
  expect(html).toContain('M1 1L2 1');
  expect(html).toContain('<circle');
  expect(html.match(/data-cell=/g)).toHaveLength(2);
});

it('bends trails through points that are no cells', () => {
  const curved: Places = {
    width: 4,
    height: 3,
    at: [
      [1, 2],
      [3, 2],
    ],
    bends: [[2, 1]],
  };
  expect(placesRoute(curved, true)).toEqual({ x: [3, 1, 2], y: [1, 1, 2] });
  const html = renderToStaticMarkup(<Grid places={curved} trail={[[0, 2, 1]]} cell={() => ({})} />);
  expect(html).toContain('M1 2L2 1L3 2');
  expect(html.match(/data-cell=/g)).toHaveLength(2);
});

it('draws sticks and scores them', () => {
  const html = renderToStaticMarkup(<Dice values={[0, 0, 0, 0]} sticks total={() => 5} />);
  expect(html).toContain('Sticks, total 5');
  expect(html.match(/data-stick=/g)).toHaveLength(4);
});

it('draws ground beneath rows and columns', () => {
  const html = renderToStaticMarkup(
    <Grid columns={3} rows={2} flip ground={<circle r={0.5} />} cell={() => ({})} />,
  );
  expect(html).toContain('data-ground');
  expect(html).toContain('viewBox="0 0 3 2"');
  expect(html).toContain('rotate(180 1.5 1)');
  expect(html.indexOf('<circle')).toBeLessThan(html.indexOf('data-cell='));
});
