// Reads a batch of puzzles typed or pasted by an author.
import type { Json } from 'zolvery/runtime';
import { readContent } from '../boards/text';

export interface Upload {
  content: Json;
  title?: string;
}

const titled = (v: unknown): v is Upload =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  'content' in v &&
  Object.keys(v).every((k) => k === 'content' || k === 'title') &&
  (!('title' in v) || typeof v.title === 'string');

/**
 * A JSON list holds one puzzle per item, and an item may be
 * `{ "title": ..., "content": ... }`. Otherwise each line is one puzzle, or
 * each block between lines of `---` when there are any.
 */
export function readBatch(text: string): Upload[] {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith('[')) {
    let list: unknown;
    try {
      list = JSON.parse(t);
    } catch {
      // One list per line.
    }
    if (Array.isArray(list)) return list.map((v) => (titled(v) ? v : { content: v as Json }));
  }
  const blocks = /^---\s*$/m.test(t) ? t.split(/^---\s*$/m) : t.split('\n');
  return blocks
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b, i) => {
      try {
        return { content: readContent(b) };
      } catch {
        throw new Error(`Puzzle ${i + 1} isn't valid JSON`);
      }
    });
}
