import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { blankDrawing, decodeDrawing, encodeDrawing, isDrawing } from '../play/drawing';
import { DrawingView, SketchPad, useSketchPad } from './drawing';
import { Ink, inkBox, simplify, strokePath } from './ink';
import { SceneShapes } from './scene';

function circle(ink: Ink, cx = 160, cy = 160, r = 80) {
  ink.begin(cx + r, cy);
  for (let i = 1; i <= 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    ink.move(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  ink.end();
}

function scribble(ink: Ink, k: number) {
  if (!ink.begin(20, 20 + (k % 20) * 14)) return;
  for (let i = 1; i < 140; i++) ink.move(20 + i * 2, 160 + 120 * Math.sin(i / 3 + k));
  ink.end();
}

describe('sketch pad', () => {
  it('simplifies strokes and keeps corners', () => {
    expect(simplify([0, 0, 10, 0.2, 20, 0, 30, 0, 30, 10, 30, 20], 1)).toEqual([
      0, 0, 30, 0, 30, 20,
    ]);
    expect(strokePath([0, 0, 30, 0, 30, 20])).toBe('M0 0L30 0L30 20');
    expect(strokePath([5, 5])).toBe('M5 5h0.01');
    const ink = new Ink();
    circle(ink);
    expect(ink.drawing.length).toBeLessThan(120);
    expect(strokePath(ink.strokes[0].points)).toContain('C');
  });

  it('undoes, clears, and resets', () => {
    const ink = new Ink();
    const heard: string[] = [];
    ink.onChange = (d) => heard.push(d);
    expect(ink.drawing).toBe(blankDrawing());
    circle(ink);
    const one = ink.drawing;
    ink.setThick(true);
    ink.begin(10, 10);
    ink.move(50, 60);
    const two = ink.take();
    expect(decodeDrawing(two).strokes[1]).toEqual({ thick: true, points: [10, 10, 50, 60] });
    ink.clear();
    expect(ink.empty).toBe(true);
    ink.undo();
    expect(ink.drawing).toBe(two);
    ink.undo();
    expect(ink.drawing).toBe(one);
    expect(heard).toEqual([one, two, blankDrawing(), two, one]);
    ink.reset();
    expect(ink.empty).toBe(true);
    expect(ink.canUndo).toBe(false);
    expect(ink.thick).toBe(true);
  });

  it('stops at the stroke limit', () => {
    const ink = new Ink({ strokes: 1 });
    circle(ink);
    expect(ink.full).toBe('strokes');
    expect(ink.begin(1, 1)).toBe(false);
    ink.undo();
    expect(ink.begin(1, 1)).toBe(true);
  });

  it('never outgrows its size', () => {
    for (const size of [100, 600, 2500]) {
      const ink = new Ink({ size });
      for (let k = 0; k < 100 && !ink.full; k++) {
        scribble(ink, k);
        expect(isDrawing(ink.drawing, { size })).toBe(true);
      }
      expect(ink.full).toBe('ink');
      expect(ink.empty).toBe(false);
      ink.undo();
      expect(ink.full).toBe(null);
    }
  });

  it('starts from a given drawing and ignores a broken one', () => {
    const d = encodeDrawing({ width: 400, height: 320, strokes: [{ points: [1, 2, 90, 90] }] });
    expect(new Ink({ initial: d }).drawing).toBe(d);
    expect(new Ink({ initial: 'junk' }).drawing).toBe(blankDrawing());
  });

  it('takes the shape of its box only when asked and untouched', () => {
    const fixed = new Ink();
    fixed.fit(600, 300);
    expect(fixed.width).toBe(320);
    const ink = new Ink({ aspect: 'fill' });
    ink.fit(300, 450);
    expect([ink.width, ink.height]).toEqual([320, 480]);
    circle(ink);
    ink.fit(600, 300);
    expect(ink.width).toBe(320);
    ink.reset();
    expect(ink.width).toBe(640);
  });

  it('frames the ink', () => {
    const shape = { width: 320, height: 320, strokes: [{ points: [100, 100] }] };
    expect(inkBox(shape)).toEqual([20, 20, 160, 160]);
  });

  it('tells of the stroke under way', () => {
    const ink = new Ink({ thick: true });
    const heard: unknown[] = [];
    ink.onStroke = (s) => heard.push(s ? [s.thick, s.points.length / 2] : null);
    ink.onChange = () => heard.push('changed');
    ink.begin(10, 10);
    ink.move(50, 10);
    ink.end();
    ink.begin(10, 10);
    ink.reset();
    expect(heard).toEqual([[true, 1], [true, 2], null, 'changed', [true, 1], null]);
  });

  it('traces lines in a scene', () => {
    const drawing = encodeDrawing({
      width: 320,
      height: 320,
      strokes: [{ points: [0, 0, 100, 0] }, { points: [0, 50, 100, 50] }],
    });
    const scene = {
      width: 320,
      height: 320,
      time: 4,
      shapes: [{ drawing, trace: [0, 4] as [number, number] }],
    };
    const at = (t: number) => renderToStaticMarkup(createElement(SceneShapes, { scene, t }));
    expect(at(0)).not.toContain('<path');
    expect(at(1)).toContain('d="M0 0L50 0"');
    expect(at(1).match(/<path/g)).toHaveLength(1);
    expect(at(4).match(/<path/g)).toHaveLength(2);
  });

  it('renders', () => {
    const d = encodeDrawing({
      width: 320,
      height: 320,
      strokes: [{ thick: true, points: [1, 2, 9, 9] }],
    });
    const view = renderToStaticMarkup(createElement(DrawingView, { drawing: d, label: 'Cat' }));
    expect(view).toContain('aria-label="Cat"');
    expect(view).toContain('stroke-width="10"');
    expect(renderToStaticMarkup(createElement(DrawingView, { drawing: '<x>' }))).not.toContain(
      '<path',
    );
    const Host = () => createElement(SketchPad, { pad: useSketchPad(), hint: 'Draw here' });
    expect(renderToStaticMarkup(createElement(Host))).toContain('Draw here');
    const Bare = () => createElement(SketchPad, { pad: useSketchPad(), tools: false });
    expect(renderToStaticMarkup(createElement(Bare))).not.toContain('Drawing tools');
  });
});
