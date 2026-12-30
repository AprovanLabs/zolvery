import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { frameDocument, framePolicy, manifestFor } from './frame';
import { parseMessage } from './host';

const make = (code = 'exports.default = () => null', extra = {}) =>
  frameDocument({
    runtime: 'window.__patchwork = {}',
    code,
    manifest: manifestFor('g', ['match']),
    ...extra,
  });

describe('frameDocument', () => {
  it('sandboxes the document and denies the network', () => {
    const csp = make().headers['content-security-policy'];
    expect(csp).toMatch(/^sandbox allow-scripts; default-src 'none';/);
    for (const d of ['connect-src', 'frame-src', 'form-action', 'base-uri', 'worker-src']) {
      expect(csp).toContain(`${d} 'none'`);
    }
    expect(csp).not.toMatch(/allow-same-origin|unsafe-eval|https?:|script-src[^;]*unsafe-inline/);
    expect(() => framePolicy(["x' 'unsafe-inline"])).toThrow();
  });

  it('pins every script by hash and is deterministic', () => {
    const doc = make('exports.default = () => "</script><b><!--"');
    const scripts = [...doc.html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(scripts).toHaveLength(3);
    for (const s of scripts) {
      expect(doc.headers['content-security-policy']).toContain(
        createHash('sha256').update(s).digest('base64'),
      );
    }
    expect(make().hash).toBe(make().hash);
    expect(make('1').hash).not.toBe(make().hash);
    expect(() => make('1', { runtime: '</script>' })).toThrow();
  });

  it('supports a separate origin', () => {
    expect(
      make('1', { ancestor: 'https://example.com' }).headers['content-security-policy'],
    ).toContain('frame-ancestors https://example.com');
    expect(() => make('1', { ancestor: 'https://example.com; script-src *' })).toThrow();
  });
});

describe('parseMessage', () => {
  const call = (payload: unknown, id: unknown = '1') =>
    parseMessage({ type: 'service-call', id, payload });
  const ok = { namespace: 'match', procedure: 'move', args: [{ a: 1 }] };

  it('accepts only well-formed messages', () => {
    expect(call(ok)).toEqual({
      type: 'call',
      id: '1',
      namespace: 'match',
      operation: 'move',
      args: { a: 1 },
    });
    expect(call({ ...ok, args: [{}, {}] })).toBeNull();
    expect(call({ ...ok, args: ['x'] })).toBeNull();
    expect(call({ ...ok, namespace: 'a/b' })).toBeNull();
    expect(call({ ...ok, args: [{ a: 'x'.repeat(20_000) }] })).toBeNull();
    expect(call(ok, 5)).toBeNull();
    expect(parseMessage({ type: 'widget-resize', height: Number.NaN })).toBeNull();
    expect(parseMessage({ type: 'widget-resize', height: 1e9 })).toEqual({
      type: 'resize',
      height: 4000,
    });
    expect(parseMessage({ type: 'widget-log', message: 'hi' })).toBeNull();
    expect(parseMessage('x')).toBeNull();
  });
});
