// Reads a compiled rules program for what real-time games must avoid.
// Node side only.

/** The sections of an unminified esbuild bundle that came from the game's own files. */
export function gameCode(program: string): { file: string; code: string }[] {
  const out: { file: string; code: string }[] = [];
  let at: { file: string; code: string } | null = null;
  for (const line of program.split('\n')) {
    const head = /^ {2}\/\/ ([\w-]+):(.+)$/.exec(line);
    if (head) {
      at = head[1] === 'game' && /\.[jt]sx?$/.test(head[2]) ? { file: head[2], code: '' } : null;
      if (at) out.push(at);
    } else if (at) at.code += `${line}\n`;
  }
  return out;
}

/** Whether a rules program looks like a real-time game, before it can be run. */
export const looksRealtime = (program: string) => {
  const code = gameCode(program)
    .map((s) => s.code)
    .join('');
  return /\brealtime\b/.test(code) && /\bmaxSteps\b/.test(code);
};

// Blanks strings, comments, and the text of templates, keeping code inside `${}`.
function bare(code: string): string {
  let out = '';
  const depth: number[] = [];
  let i = 0;
  const template = () => {
    while (i < code.length) {
      const c = code[i++];
      if (c === '\\') i++;
      else if (c === '`') return;
      else if (c === '$' && code[i] === '{') {
        i++;
        depth.push(0);
        out += '(';
        return;
      }
    }
  };
  while (i < code.length) {
    const c = code[i++];
    if (c === '"' || c === "'") {
      while (i < code.length && code[i] !== c) i += code[i] === '\\' ? 2 : 1;
      i++;
      out += '""';
    } else if (c === '`') {
      out += '""';
      template();
    } else if (c === '/' && code[i] === '/') {
      while (i < code.length && code[i] !== '\n') i++;
    } else if (c === '/' && code[i] === '*') {
      const end = code.indexOf('*/', i + 1);
      i = end < 0 ? code.length : end + 2;
    } else if (depth.length && c === '}' && depth[depth.length - 1] === 0) {
      depth.pop();
      out += ')';
      template();
    } else {
      if (depth.length && c === '{') depth[depth.length - 1]++;
      if (depth.length && c === '}') depth[depth.length - 1]--;
      out += c;
    }
  }
  return out;
}

const GLOBALS =
  'Date|Intl|performance|crypto|globalThis|window|document|navigator|setTimeout|setInterval|requestAnimationFrame|WeakRef|FinalizationRegistry|eval';
const GLOBAL = new RegExp(`(?<![\\w$.])(${GLOBALS})\\s*(?:\\.|\\(|\\[)|\\bnew\\s+(${GLOBALS})\\b`);
const METHOD = /\.(localeCompare|toLocale\w+)\s*\(/;
const RANDOM = /\bMath\.random\b/;

/** The first thing in a rules program that differs between devices and the server. */
export function unsteady(program: string): string | null {
  for (const { file, code } of gameCode(program)) {
    const text = bare(code);
    if (RANDOM.test(text)) return `${file} uses Math.random. Use ctx.random in rules.`;
    const g = GLOBAL.exec(text);
    const m = METHOD.exec(text);
    const name = g ? (g[1] ?? g[2]) : m?.[1];
    if (name)
      return `${file} uses ${name} in its rules, which differs between devices and the server. Keep it in the view.`;
  }
  return null;
}
