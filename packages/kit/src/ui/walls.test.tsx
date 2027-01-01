import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { edgeGrid } from '../play/edges';
import { Grid } from './grid';
import { WallLayer, wallPath } from './walls';

describe('walls on a Grid', () => {
  it('joins walls in one line and turns with the board', () => {
    expect(wallPath(2, 2, (e) => e < 2)).toBe('M0 0H2');
    expect(wallPath(2, 2, (e) => e === 6 || e === 9)).toBe('M0 0V2');
    expect(wallPath(2, 3, (e) => e === 0, true)).toBe('M3 2H2');
  });

  it('sizes the board and marks walls', () => {
    const walls = edgeGrid(2, 3).fillEdges(1);
    const html = renderToStaticMarkup(
      <Grid walls={{ rows: 2, cols: 3, walls, marked: [4] }} cell={() => ({})} />,
    );
    expect(html.match(/data-cell=/g)).toHaveLength(6);
    expect(html).toContain('data-walls');
    expect(html).toContain('data-marked');
  });

  it('leaves out walls among hidden cells', () => {
    const walls = edgeGrid(1, 3).fillEdges(1);
    const html = renderToStaticMarkup(
      <WallLayer rows={1} cols={3} walls={walls} shown={(i) => i === 0} />,
    );
    expect(html).toContain('d="M0 0H1M0 1H1M0 0V1M1 0V1"');
  });
});
