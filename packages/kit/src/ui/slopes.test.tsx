import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { type Slope, slopeField } from '../play/slopes';
import { SlopeGround } from './slopes';

it('draws every slope with arrows pointing downhill', () => {
  const list: Slope[] = [
    { shape: 'ramp', from: [200, 200], to: [300, 200], r: 70, fall: [0, 1] },
    { shape: 'ramp', from: [600, 150], r: 20 },
    { shape: 'hill', from: [200, 450], r: 100 },
    { shape: 'bowl', from: [500, 450], to: [700, 400], r: 90 },
  ];
  const html = renderToStaticMarkup(
    <svg aria-hidden="true">
      <SlopeGround field={slopeField(list)} width={960} height={600} />
    </svg>,
  );
  expect(html.match(/data-slope=/g)).toHaveLength(4);
  const arrows = [...html.matchAll(/<path d="([^"]*)"[^>]*stroke-linejoin/g)].map((m) => m[1]);
  expect(arrows).toHaveLength(4);
  for (const d of arrows) {
    expect(d).toMatch(/^M/);
    expect(d).not.toMatch(/NaN/);
  }
  // The first arrow on the ramp points down the screen.
  const [x0, y0, x1, y1] = arrows[0].match(/-?[\d.]+/g)!.map(Number);
  expect(x1).toBe(x0);
  expect(y1).toBeGreaterThan(y0);
});
