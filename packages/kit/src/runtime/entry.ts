// Checks what a vote board with a style takes in and gives out.
import type { Dealt, Json, Scene, VoteStyle } from '../api';
import { unpack } from '../play/drawing';
import { sceneProblem } from '../play/scene';
import { hasLink, hasPhone, unfit } from '../play/screen';
import { check, copy, isInt, isObject, isText } from './check';
import { LIMITS } from './protocol';

const TEXTS: Record<string, number> = { title: 80, text: 600, caption: 200, reveal: 200 };
const LISTS: Record<string, [number, number]> = {
  lines: [16, 120],
  bold: [8, 40],
  tags: [8, 30],
  choices: [2, 100],
};

const strings = (v: unknown, most: number, long: number) =>
  Array.isArray(v) &&
  v.length >= 1 &&
  v.length <= most &&
  v.every((s) => typeof s === 'string' && s.length <= long);

/** A detached copy of an entry for a board with a `style`. */
export function checkEntry(value: unknown, style?: VoteStyle, what = 'The entry'): Json {
  return checkShape(copy<any>(value, what, LIMITS.moveBytes), style, what, false);
}

function checkShape(e: any, style: VoteStyle | undefined, what: string, inner: boolean): Json {
  if (style === 'split')
    check(
      isObject(e) &&
        strings(e.choices, 2, 100) &&
        e.choices.length === 2 &&
        e.choices.every(Boolean),
      `${what} needs two choices`,
    );
  if (typeof e === 'string') {
    check(isText(e, TEXTS.text), `${what} needs 1 to ${TEXTS.text} characters`);
    return e;
  }
  if (Array.isArray(e)) {
    check(strings(e, ...LISTS.lines), `${what} holds up to 16 lines of 120 characters`);
    return e;
  }
  check(isObject(e) && Object.keys(e).length, `${what} must be text, lines, or an object`);
  for (const k of Object.keys(e)) {
    const v = e[k];
    if (Object.hasOwn(TEXTS, k))
      check(
        typeof v === 'string' && v.length <= TEXTS[k],
        `${k} holds up to ${TEXTS[k]} characters`,
      );
    else if (Object.hasOwn(LISTS, k))
      check(
        strings(v, ...LISTS[k]) && (k !== 'choices' || v.length === 2),
        `${k} holds up to ${LISTS[k][0]} texts of ${LISTS[k][1]} characters`,
      );
    else if (k === 'drawing') check(unpack(v), `${what} has an unreadable drawing`);
    else if (k === 'preview' && !inner) {
      check(!isObject(v) || !('reveal' in v), 'A preview has no reveal');
      checkShape(v, undefined, 'The preview', true);
    } else if (k === 'scene') {
      const why = sceneProblem(v);
      check(!why, why ?? '');
    } else check(false, `${what} can't have ${k}`);
  }
  return e;
}

/** Every piece of text an entry shows. */
export function entryTexts(e: Json | undefined): string[] {
  if (typeof e === 'string') return [e];
  if (Array.isArray(e)) return e.flatMap(entryTexts);
  if (!isObject(e)) return [];
  const o: Record<string, any> = e;
  const out: string[] = [];
  for (const k of Object.keys(e)) {
    if (k === 'drawing' || k === 'bold') continue;
    if (k === 'scene') {
      if (typeof o.scene?.label === 'string') out.push(o.scene.label);
      for (const h of o.scene?.shapes ?? []) if (typeof h?.text === 'string') out.push(h.text);
    } else out.push(...entryTexts(e[k]));
  }
  return out.filter(Boolean);
}

/** The picture of an entry, a lone drawing included, or null. */
export function pictureOf(value: Json | undefined): Scene | null {
  if (!isObject(value)) return null;
  const e: Record<string, any> = value;
  if (isObject(e.scene)) return e.scene as Scene;
  const d = typeof e.drawing === 'string' ? unpack(e.drawing) : null;
  return (
    d && {
      width: d.width,
      height: d.height,
      label: 'Drawing',
      shapes: [{ drawing: e.drawing }],
    }
  );
}

/** Why the text of an entry can't be shown to other players, or null. */
export function entryProblem(e: Json | undefined): string | null {
  const texts = entryTexts(e).map((t) => t.normalize('NFKC'));
  for (const t of texts) {
    if (hasLink(t)) return 'Leave out links';
    if (hasPhone(t)) return 'Leave out long numbers';
    if (unfit(t)) return 'Choose different words';
  }
  // Words split across lines.
  const o: any = e;
  for (const part of [o, isObject(o) ? o.preview : null]) {
    const lines = Array.isArray(part) ? part : isObject(part) ? part.lines : null;
    if (Array.isArray(lines) && lines.length > 1 && unfit(lines.join(' ').normalize('NFKC')))
      return 'Choose different words';
  }
  return null;
}

export function checkSecret(v: unknown): Json {
  return v === undefined || v === null ? null : copy(v, 'The secret', LIMITS.secret);
}

export function checkEntryGroup(v: unknown): string {
  if (v === undefined || v === '') return '';
  check(isText(v, 60), 'A group is text of at most 60 characters');
  return v;
}

/** One entry to deal, checked. */
export function checkDealt(v: unknown, example = false): Dealt<Json, Json> {
  check(isObject(v) && v.entry != null, 'A dealt entry is { entry, secret, group }');
  return {
    entry: checkEntry(v.entry),
    secret: checkSecret(v.secret),
    group: checkEntryGroup(v.group),
    example,
  };
}

export function checkJudged(v: unknown, n: number, range: readonly number[] = [-100, 100]) {
  check(Array.isArray(v) && v.length === n, `judge() must give one value for each of ${n} dealt`);
  return (v as unknown[]).map((x) => {
    if (x === null || x === undefined) return null;
    check(
      isInt(x, range[0], range[1]),
      `judge() gives whole numbers from ${range[0]} to ${range[1]}`,
    );
    return x;
  });
}
