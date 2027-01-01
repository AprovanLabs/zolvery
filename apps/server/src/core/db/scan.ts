// Finds SQL in source files for the offline portability check.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { unportable } from './sql';

const SQL =
  /^\s*(SELECT\s[\s\S]*\sFROM\s|INSERT\s|UPDATE\s+\S+\s+SET\s|UPDATE OR|DELETE FROM|WITH\s+\w+\s+AS\s*\(|REPLACE INTO)/;
const FRAGMENT = /\b(rowid|json_each|json_extract|json_set|last_insert_rowid)\b|\bLIMIT -1\b/;
const DDL = /\b(CREATE (UNIQUE )?(TABLE|INDEX)|ALTER TABLE|DROP (TABLE|INDEX))\b/;

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

/** SQL in one file that isn't portable. `migrations` holds the text of every step. */
export function scanSource(file: string, source: string, migrations: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const check = (node: ts.Node, text: string, parts: string[]) => {
    if (DDL.test(text)) return;
    if (
      !SQL.test(text) &&
      !(FRAGMENT.test(text) && /\b(WHERE|AND|OR|ORDER BY|IN|SELECT)\b|\(\?\)/.test(text))
    )
      return;
    const pieces = parts.map(flat).filter((p) => p.length > 8);
    if (pieces.length && pieces.every((p) => migrations.includes(p))) return;
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    for (const f of unportable(text)) found.push(`${file}:${line} ${f}`);
  };
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) check(n, n.text, [n.text]);
    else if (ts.isTemplateExpression(n)) {
      const parts = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)];
      check(n, parts.join('x'), parts);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

export function scanFolder(root: string, folder: string, migrations: string): string[] {
  const dir = join(root, folder);
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.startsWith('db/'))
    .flatMap((f) => {
      const path = join(dir, f);
      return scanSource(relative(root, path), readFileSync(path, 'utf8'), migrations);
    });
}

export const migrationText = (steps: string[]) => flat(steps.join('\n'));
