// The card bank. Each deck opens with a line `== id|name|hint`, then holds one
// card a line. `Card=12` marks a card that already appeared as card 12.

export interface Deck {
  id: string;
  name: string;
  hint: string;
  cards: string[];
}

/** Longest card that still reads well from across a room. */
export const LONGEST = 44;

/** Cards with the same key count as the same card, in any deck. */
export const cardKey = (card: string) =>
  card
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/^(the|a|an) /, '')
    .replace(/[\s'’".,:;!?()\-–…]/g, '');

export function writeDecks(decks: Deck[]): string {
  const first = new Map<string, number>();
  const lines: string[] = [];
  let n = 0;
  for (const d of decks) {
    lines.push(`== ${d.id}|${d.name}|${d.hint}`);
    for (const c of d.cards) {
      const k = cardKey(c);
      const was = first.get(k);
      if (was === undefined) first.set(k, n++);
      lines.push(was === undefined ? c : `${c}=${was}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export interface Shelf {
  id: string;
  name: string;
  hint: string;
  /** Numbers of its cards. A card in two decks has one number. */
  ids: number[];
}
export interface Bank {
  decks: Shelf[];
  cards: string[];
}

export function readBank(text: string): Bank {
  const bank: Bank = { decks: [], cards: [] };
  for (const line of text.split('\n')) {
    if (!line) continue;
    if (line.charCodeAt(0) === 61) {
      const [id, name, hint] = line.slice(3).split('|');
      bank.decks.push({ id, name, hint, ids: [] });
      continue;
    }
    const at = line.indexOf('=');
    const ids = bank.decks[bank.decks.length - 1].ids;
    if (at < 0) ids.push(bank.cards.push(line) - 1);
    else ids.push(Number(line.slice(at + 1)));
  }
  return bank;
}
