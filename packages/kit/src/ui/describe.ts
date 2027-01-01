// Words for what a board cell holds when its game gives it no label.
import { isValidElement, type ReactNode } from 'react';
import type { Observation, Seat } from '../api';

interface Held {
  content?: ReactNode;
  note?: string;
  seat?: Seat;
  count?: number;
  mark?: 'dot' | 'ring' | 'cross';
  last?: boolean;
  struck?: boolean;
  won?: boolean;
}

const MARKS = { dot: 'can move here', ring: 'can take here', cross: 'crossed' };

/** Whose a piece is, in words that fit before or after it. */
function owner(seat: Seat, match: Observation | null) {
  const info = match?.seats?.[seat];
  if (!info) return `player ${seat + 1}`;
  return info.name;
}

/** Says what a cell holds, or nothing when there is nothing to say. */
export function describeCell(cell: Held, match: Observation | null): string | undefined {
  const said: string[] = [];
  const add = (s: unknown) => {
    const t = typeof s === 'number' ? String(s) : typeof s === 'string' ? s.trim() : '';
    if (t && !said.includes(t)) said.push(t);
  };
  const walk = (node: ReactNode, depth: number) => {
    if (node == null || typeof node === 'boolean' || depth > 4 || said.length > 5) return;
    if (Array.isArray(node)) {
      for (const n of node) walk(n, depth + 1);
      return;
    }
    if (!isValidElement<Record<string, any>>(node)) {
      add(node);
      return;
    }
    const p = node.props;
    const named = p['aria-label'] ?? p.label ?? p.alt;
    if (typeof named === 'string' && named.trim()) {
      add(named);
      return;
    }
    if (typeof node.type === 'string') {
      if (node.type !== 'svg') walk(p.children, depth + 1);
      return;
    }
    const who = typeof p.seat === 'number' ? owner(p.seat, match) : '';
    const thing =
      typeof p.name === 'string' ? p.name : typeof p.art === 'string' ? p.art : undefined;
    if (thing) {
      const what = thing.replace(/[-_]+/g, ' ');
      add(who ? `${what}, ${who}` : what);
      return;
    }
    if (who || p.color === 'light' || p.color === 'dark') {
      const what = `${p.crowned ? 'crowned ' : ''}${typeof p.shape === 'string' && p.shape !== 'glyph' ? p.shape : 'piece'}`;
      add(who ? `${what}, ${who}` : `${p.color} ${what}`);
    }
    if (typeof p.count === 'number') add(p.count);
    walk(p.children, depth + 1);
  };
  walk(cell.content, 0);
  if (cell.seat !== undefined && !said.some((s) => s.includes(owner(cell.seat!, match))))
    add(owner(cell.seat, match));
  if (cell.count !== undefined && cell.count > 1) add(cell.count);
  add(cell.note);
  if (cell.mark) add(MARKS[cell.mark]);
  if (cell.struck) add('struck out');
  if (cell.won) add('winning');
  if (cell.last) add('last move');
  return said.length ? said.join(', ').slice(0, 120) : undefined;
}
