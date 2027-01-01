import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { blockLayout, blockShape, type GridBlock } from '../play/blocks';
import { grid } from '../play/grid';
import { nudge, pressTargets, puller } from './blockmoves';
import { BlockBoard, BlockPiece } from './blocks';

const g = grid(6, 5);
const layout = blockLayout(g, { slide: 'along', gates: [{ cell: 2, dir: [-1, 0], only: [0] }] });
const blocks: GridBlock[] = [
  { shape: blockShape(2, 1), at: g.at(3, 2) },
  { shape: blockShape(1, 2), at: g.at(1, 1) },
];
const clear: GridBlock[] = [blocks[0], { ...blocks[1], at: g.at(1, 3) }];

describe('moving blocks by hand', () => {
  it('presses where the leading end lands', () => {
    expect([...pressTargets(layout, blocks, 0)]).toEqual([
      [g.at(2, 2), g.at(2, 2)],
      [g.at(5, 2), g.at(4, 2)],
    ]);
    expect(pressTargets(layout, clear, 0).get(2)).toBe(-1);
  });

  it('nudges one cell at a time', () => {
    expect(nudge(layout, blocks, 0, [-1, 0])).toBe(g.at(2, 2));
    expect(nudge(layout, blocks, 0, [0, 1])).toBeNull();
    const near = layout.apply(clear, [0, g.at(1, 2)]);
    expect(nudge(layout, near, 0, [-1, 0])).toBe(-1);
  });

  it('drags along the block and stops at others', () => {
    const pull = puller(layout, blocks, 0);
    expect(pull(0, -0.1).to).toBe(blocks[0].at);
    expect(pull(0, -0.4).to).toBe(g.at(2, 2));
    expect(pull(0, -3)).toEqual({ x: 2, y: 2, to: g.at(2, 2), stuck: true });
    expect(pull(2, 0).stuck).toBe(true);
    expect(puller(layout, clear, 0)(0, -3).to).toBe(-1);
  });

  it('drags around corners', () => {
    const h = grid(3);
    const round = blockLayout(h, { slide: 'around', walls: [1] });
    const pull = puller(round, [{ shape: blockShape(1, 1), at: 0 }], 0);
    expect(pull(0, 1).to).toBe(3);
    expect(pull(1, 1).to).toBe(4);
    expect(pull(1, 0).to).toBe(4);
  });

  it('carries lifted blocks on and off', () => {
    const h = grid(4);
    const fit = blockLayout(h, { slide: 'lift', liftOff: true });
    const one = [{ shape: blockShape(1, 2), at: -1 }];
    expect(puller(fit, one, 0)(1.1, 2.2).to).toBe(h.at(2, 1));
    expect(puller(fit, one, 0)(1, 6).to).toBe(-1);
    expect(pressTargets(fit, one, 0).get(h.at(0, 3))).toBe(h.at(0, 2));
    const on = fit.apply(one, [0, 0]);
    expect(puller(fit, on, 0)(0, 6).to).toBe(-1);
  });
});

describe('BlockBoard', () => {
  it('names blocks and the spots they can reach', () => {
    const html = renderToStaticMarkup(
      <BlockBoard
        layout={layout}
        blocks={blocks}
        onMove={() => {}}
        selected={0}
        look={(i) => ({ label: i ? 'Crate' : 'Cart' })}
      />,
    );
    expect(html).toContain('aria-label="Cart at c3"');
    expect(html).toContain('aria-label="Slide Cart up 1 to c4"');
    expect(html).toContain('z-block-gate');
    expect(html).not.toContain('z-block-tray');
  });

  it('keeps lifted blocks in a tray with tools', () => {
    const fit = blockLayout(g, { slide: 'lift', liftOff: true });
    const html = renderToStaticMarkup(
      <BlockBoard
        layout={fit}
        blocks={[{ shape: blockShape(1, 2), at: -1 }]}
        onMove={() => {}}
        onTurn={() => {}}
        flips
        look={() => ({ label: 'Domino', text: [3, 5], seams: true })}
      />,
    );
    expect(html).toContain('aria-label="Domino 3 5"');
    for (const t of ['Turn', 'Flip', 'Take off']) expect(html).toContain(t);
  });

  it('draws one piece alone', () => {
    expect(renderToStaticMarkup(<BlockPiece shape={blockShape(1, 2)} label="Bar" />)).toContain(
      'width="56"',
    );
  });
});
