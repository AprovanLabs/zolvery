// Renders an author's rules. Builds React elements only, so raw HTML stays text.
import { Fragment, type ReactNode } from 'react';

const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(\*[^*\s][^*\n]*?\*)|(\[[^\]\n]+\]\([^)\s]+\))/;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  for (let m = INLINE.exec(rest); m; m = INLINE.exec(rest)) {
    if (m.index) out.push(rest.slice(0, m.index));
    const [all, code, strong, em] = m;
    const key = out.length;
    if (code) out.push(<code key={key}>{all.slice(1, -1)}</code>);
    else if (strong) out.push(<strong key={key}>{inline(all.slice(2, -2))}</strong>);
    else if (em) out.push(<em key={key}>{inline(all.slice(1, -1))}</em>);
    else {
      const cut = all.indexOf('](');
      const label = inline(all.slice(1, cut));
      const href = all.slice(cut + 2, -1);
      out.push(
        /^https?:\/\//i.test(href) ? (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
            {label}
          </a>
        ) : (
          <Fragment key={key}>{label}</Fragment>
        ),
      );
    }
    rest = rest.slice(m.index + all.length);
  }
  if (rest) out.push(rest);
  return out;
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBER = /^\s*\d+[.)]\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const starts = (l: string) =>
  !l.trim() ||
  HEADING.test(l) ||
  BULLET.test(l) ||
  NUMBER.test(l) ||
  RULE.test(l) ||
  /^(```|>)/.test(l);

const cells = (l: string) =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

/** Parses Markdown into blocks. A leading top-level heading is dropped as the title. */
export function blocks(source: string): ReactNode[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  const take = (ok: (l: string) => boolean) => {
    const got: string[] = [];
    while (i < lines.length && ok(lines[i])) got.push(lines[i++]);
    return got;
  };
  while (i < lines.length && !lines[i].trim()) i++;
  if (/^#\s/.test(lines[i] ?? '')) i++;

  while (i < lines.length) {
    const line = lines[i];
    const key = i;
    const heading = HEADING.exec(line);
    const item = BULLET.test(line) ? BULLET : NUMBER.test(line) ? NUMBER : null;
    if (!line.trim()) i++;
    else if (line.startsWith('```')) {
      i++;
      const body = take((l) => !l.startsWith('```'));
      i++;
      out.push(
        <pre key={key}>
          <code>{body.join('\n')}</code>
        </pre>,
      );
    } else if (heading) {
      i++;
      out.push(<h3 key={key}>{inline(heading[2])}</h3>);
    } else if (RULE.test(line)) {
      i++;
      out.push(<hr key={key} />);
    } else if (item) {
      const items: string[] = [];
      while (i < lines.length && lines[i].trim()) {
        const m = item.exec(lines[i]);
        if (m) items.push(m[1]);
        else if (starts(lines[i])) break;
        else items[items.length - 1] += ` ${lines[i].trim()}`;
        i++;
      }
      const List = item === BULLET ? 'ul' : 'ol';
      out.push(
        <List key={key}>
          {items.map((t, n) => (
            <li key={n}>{inline(t)}</li>
          ))}
        </List>,
      );
    } else if (line.startsWith('>')) {
      const body = take((l) => l.startsWith('>')).map((l) => l.replace(/^>\s?/, ''));
      out.push(<blockquote key={key}>{inline(body.join(' '))}</blockquote>);
    } else if (line.includes('|') && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? '')) {
      const head = cells(line);
      i += 2;
      const rows = take((l) => l.includes('|')).map(cells);
      out.push(
        <div key={key} className="prose-table">
          <table>
            <thead>
              <tr>
                {head.map((c, n) => (
                  <th key={n}>{inline(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={n}>
                  {r.map((c, k) => (
                    <td key={k}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else {
      i++;
      const body = [line, ...take((l) => !starts(l))];
      out.push(<p key={key}>{inline(body.map((l) => l.trim()).join(' '))}</p>);
    }
  }
  return out;
}

export function Markdown({ source }: { source: string }) {
  return <div className="prose">{blocks(source)}</div>;
}
