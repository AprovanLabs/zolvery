// Splits one ES module into a module per declaration, so a bundler can leave
// out the declarations of a file that nothing uses. Build time only.
import { createRequire } from 'node:module';
import type * as TS from 'typescript';

/** Loads TypeScript, which only builds have. The server never calls this. */
export function loadParser(from: string): typeof TS {
  const name = 'typescript';
  return createRequire(from)(name);
}

/** Where an imported name comes from. */
export interface Source {
  spec: string;
  name: string;
}

/** Declarations of one file that must stay together. */
export interface Part {
  code: string;
  /** Names it declares. */
  names: string[];
  /** Names it uses from other parts of the same file. */
  inner: string[];
  /** Names it uses from other modules, by the name it uses. */
  outer: [string, Source][];
  /** Each declaration with its place in the file. */
  pieces: [at: number, code: string][];
}

export interface Parts {
  parts: Part[];
  /** The part behind each declared name. */
  owner: Map<string, number>;
  /** For each exported name, the declared name or the import behind it. */
  exports: Map<string, string | Source>;
  /** With `inPlace`: modules whose every name this one passes on. */
  stars: string[];
  /** With `inPlace`: modules imported for their side effects. */
  bare: string[];
}

interface Unit {
  code: string;
  names: string[];
  uses: Set<string>;
  sets: Set<string>;
  /** True when it holds a value, false for a function. */
  value: boolean;
  /** What evaluating it calls. Empty when the callee is computed. */
  calls: string[];
}

/**
 * Splits `text`, an ES module as esbuild prints it. Returns null when the
 * module has statements that must stay together.
 *
 * With `inPlace`, the parts are meant to be joined again in one module. Then
 * re-exports are read too, and a module that must stay together is one part.
 */
export function splitParts(ts: typeof TS, text: string, inPlace = false): Parts | null {
  const K = ts.SyntaxKind;
  const file = ts.createSourceFile('m.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const imports = new Map<string, Source>();
  const exported: [string, string][] = [];
  const units: Unit[] = [];
  const stars: string[] = [];
  const bare: string[] = [];
  let together = false;

  const bound = (n: TS.BindingName, out: string[] = []) => {
    if (ts.isIdentifier(n)) out.push(n.text);
    else for (const e of n.elements) if (!ts.isOmittedExpression(e)) bound(e.name, out);
    return out;
  };

  const unit = (code: string, names: string[], node: TS.Node, value: boolean, calls: string[]) => {
    const uses = new Set<string>();
    const sets = new Set<string>();
    const target = (n: TS.Node) => {
      if (ts.isIdentifier(n)) sets.add(n.text);
      else if (!ts.isPropertyAccessExpression(n) && !ts.isElementAccessExpression(n))
        n.forEachChild(target);
    };
    const walk = (n: TS.Node) => {
      if (ts.isIdentifier(n)) {
        uses.add(n.text);
        return;
      }
      if (ts.isPropertyAccessExpression(n)) return walk(n.expression);
      if (
        (ts.isPropertyAssignment(n) || ts.isMethodDeclaration(n)) &&
        !ts.isComputedPropertyName(n.name)
      ) {
        n.forEachChild((c) => {
          if (c !== n.name) walk(c);
        });
        return;
      }
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind >= K.FirstAssignment &&
        n.operatorToken.kind <= K.LastAssignment
      )
        target(n.left);
      else if (
        (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
        (n.operator === K.PlusPlusToken || n.operator === K.MinusMinusToken)
      )
        target(n.operand);
      else if (
        (ts.isForInStatement(n) || ts.isForOfStatement(n)) &&
        !ts.isVariableDeclarationList(n.initializer)
      )
        target(n.initializer);
      n.forEachChild(walk);
    };
    walk(node);
    units.push({ code, names, uses, sets, value, calls });
  };

  /** The root names of what evaluating `n` calls. */
  const callsIn = (n: TS.Node, out: string[] = []) => {
    if (ts.isFunctionLike(n)) return out;
    if (ts.isCallExpression(n) || ts.isNewExpression(n) || ts.isTaggedTemplateExpression(n)) {
      let f: TS.Node = ts.isTaggedTemplateExpression(n) ? n.tag : n.expression;
      while (ts.isPropertyAccessExpression(f) || ts.isCallExpression(f)) f = f.expression;
      if (ts.isIdentifier(f)) out.push(f.text);
      else if (!ts.isStringLiteralLike(f) && !ts.isArrayLiteralExpression(f)) out.push('');
      // Callbacks may run at once, so what they call counts too.
      for (const a of ts.isTaggedTemplateExpression(n) ? [] : (n.arguments ?? []))
        if (ts.isArrowFunction(a) || ts.isFunctionExpression(a)) callsIn(a.body, out);
    }
    n.forEachChild((c) => void callsIn(c, out));
    return out;
  };

  for (const s of file.statements) {
    if (ts.isImportDeclaration(s)) {
      const spec = (s.moduleSpecifier as TS.StringLiteral).text;
      const c = s.importClause;
      if (!c && inPlace) {
        bare.push(spec);
        continue;
      }
      if (!c || c.name || !c.namedBindings || !ts.isNamedImports(c.namedBindings)) return null;
      for (const e of c.namedBindings.elements) {
        const name = (e.propertyName ?? e.name).text;
        imports.set(e.name.text, { spec, name });
      }
    } else if (ts.isExportDeclaration(s)) {
      if (inPlace && s.moduleSpecifier) {
        const spec = (s.moduleSpecifier as TS.StringLiteral).text;
        if (!s.exportClause) {
          stars.push(spec);
          continue;
        }
        if (!ts.isNamedExports(s.exportClause)) return null;
        for (const e of s.exportClause.elements) {
          const local = `*${e.name.text}`;
          imports.set(local, { spec, name: (e.propertyName ?? e.name).text });
          exported.push([local, e.name.text]);
        }
        continue;
      }
      if (s.moduleSpecifier || !s.exportClause || !ts.isNamedExports(s.exportClause)) return null;
      for (const e of s.exportClause.elements)
        exported.push([(e.propertyName ?? e.name).text, e.name.text]);
    } else if (ts.isFunctionDeclaration(s) && s.name) {
      unit(s.getText(), [s.name.text], s, false, []);
    } else if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        const init = d.initializer;
        const pure = init && /^\s*\/\*\s*@__PURE__\s*\*\//.test(text.slice(init.pos, init.end));
        const value = !init || !ts.isFunctionLike(init);
        const names = bound(d.name);
        if (!names.length && inPlace) {
          together = true;
          unit(`var ${d.getFullText().trim()};`, names, d, true, []);
          continue;
        }
        if (!names.length) return null;
        unit(`var ${d.getFullText().trim()};`, names, d, value, pure ? [] : callsIn(d));
      }
    } else if (inPlace) {
      together = true;
      const named = (s as TS.ClassDeclaration).name;
      const names = ts.isClassDeclaration(s) && named ? [named.text] : [];
      unit(s.getText(), names, s, true, []);
    } else return null;
  }

  const owner = new Map<string, number>();
  units.forEach((u, i) => {
    for (const n of u.names) owner.set(n, i);
  });
  const up = units.map((_, i) => i);
  const top = (i: number): number => {
    if (up[i] !== i) up[i] = top(up[i]);
    return up[i];
  };
  const merge = (a: number, b: number) => {
    const [x, y] = [top(a), top(b)];
    up[Math.max(x, y)] = Math.min(x, y);
  };

  if (together) for (let i = 1; i < units.length; i++) merge(0, i);

  // A variable that changes stays with everything that reads or writes it.
  const changing = new Set<string>();
  for (const u of units) for (const n of u.sets) if (owner.has(n)) changing.add(n);
  const inner = (u: Unit) => [...u.uses].filter((n) => owner.has(n)).map((n) => owner.get(n)!);
  units.forEach((u, i) => {
    for (const n of u.uses) if (changing.has(n)) merge(i, owner.get(n)!);
  });

  // A value set up by calling kit code may wire itself to other state of the
  // file, as a listener list does, so it stays with the state that code reaches.
  const kitCode = (n: string) => n === '' || owner.has(n) || !!imports.get(n)?.spec.startsWith('.');
  for (const [i, u] of units.entries()) {
    if (!u.calls.some(kitCode)) continue;
    const seen = new Set([i]);
    for (const j of seen)
      for (const k of inner(units[j])) {
        if (seen.has(k)) continue;
        seen.add(k);
        if (units[k].value) merge(i, k);
      }
  }

  // Declarations that use each other in a circle stay together.
  const index = new Map<number, number>();
  const low = new Map<number, number>();
  const stack: number[] = [];
  const open = new Set<number>();
  const edges = new Map<number, Set<number>>();
  units.forEach((u, i) => {
    const g = top(i);
    const e = edges.get(g) ?? new Set<number>();
    edges.set(g, e);
    for (const j of inner(u)) if (top(j) !== g) e.add(top(j));
  });
  const circles: number[][] = [];
  const visit = (g: number) => {
    index.set(g, index.size);
    low.set(g, index.get(g)!);
    stack.push(g);
    open.add(g);
    for (const h of edges.get(g)!) {
      if (!index.has(h)) {
        visit(h);
        low.set(g, Math.min(low.get(g)!, low.get(h)!));
      } else if (open.has(h)) low.set(g, Math.min(low.get(g)!, index.get(h)!));
    }
    if (low.get(g) !== index.get(g)) return;
    const circle: number[] = [];
    for (;;) {
      const h = stack.pop()!;
      open.delete(h);
      circle.push(h);
      if (h === g) break;
    }
    circles.push(circle);
  };
  for (const g of edges.keys()) if (!index.has(g)) visit(g);
  for (const c of circles) for (const g of c) merge(c[0], g);

  const members = new Map<number, number[]>();
  units.forEach((_, i) => {
    const g = top(i);
    const list = members.get(g);
    if (list) list.push(i);
    else members.set(g, [i]);
  });
  const number = new Map([...members.keys()].map((g, n) => [g, n]));
  const partOf = (name: string) => number.get(top(owner.get(name)!))!;

  const parts = [...members.values()].map((list): Part => {
    const names = list.flatMap((i) => units[i].names);
    const self = number.get(top(list[0]))!;
    const uses = [...new Set(list.flatMap((i) => [...units[i].uses]))];
    if (together)
      for (const n of imports.keys()) if (!n.startsWith('*') && !uses.includes(n)) uses.push(n);
    return {
      code: list.map((i) => units[i].code).join('\n'),
      names,
      inner: uses.filter((n) => owner.has(n) && partOf(n) !== self),
      outer: uses.filter((n) => imports.has(n)).map((n) => [n, imports.get(n)!]),
      pieces: list.map((i) => [i, units[i].code]),
    };
  });

  const exports: Parts['exports'] = new Map();
  for (const [local, name] of exported) {
    const at = owner.has(local) ? local : imports.get(local);
    if (!at) return null;
    exports.set(name, at);
  }
  return {
    parts,
    owner: new Map([...owner.keys()].map((n) => [n, partOf(n)])),
    exports,
    stars,
    bare,
  };
}
