// Daily content as its author types and reads it.
import type { Json } from 'zolvery/runtime';

export const showContent = (c: Json) => {
  if (typeof c === 'string') {
    try {
      if (readContent(c) === c) return c;
    } catch {}
  }
  return JSON.stringify(c, null, 2);
};

/** Plain text stays text; anything that looks like JSON must parse. */
export function readContent(text: string): Json {
  const t = text.trim();
  if (/^[[{"]/.test(t)) {
    try {
      return JSON.parse(t);
    } catch {
      throw new Error("That JSON isn't valid");
    }
  }
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}
