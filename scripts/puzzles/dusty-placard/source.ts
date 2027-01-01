// Reads the objects in the `.txt` files of this folder. Each starts with
// `## Name | other words for it`, then its drawing, then example labels after `>`.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface Source {
  name: string;
  also: string[];
  art: string;
  examples: string[];
  file: string;
}

const DIR = resolve('scripts/puzzles/dusty-placard');

export function sources(): Source[] {
  const out: Source[] = [];
  for (const file of readdirSync(DIR)
    .filter((f) => f.endsWith('.txt'))
    .sort()) {
    for (const block of readFileSync(resolve(DIR, file), 'utf8').split(/^## /m).slice(1)) {
      const [head, ...rest] = block.split('\n');
      const [name, also = ''] = head.split('|').map((s) => s.trim());
      const lines = rest.map((l) => l.trim());
      out.push({
        name,
        also: also ? also.split(',').map((s) => s.trim()) : [],
        art: lines.filter((l) => l && !l.startsWith('>')).join('\n'),
        examples: lines.filter((l) => l.startsWith('>')).map((l) => l.slice(1).trim()),
        file,
      });
    }
  }
  return out;
}
