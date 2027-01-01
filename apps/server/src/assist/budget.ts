// The operator's daily budget for AI help, in micro-dollars.
import { AI_DAILY_CAP, AI_MAKER_SHARE } from 'zolvery/platform';
import type { LedgerPlan } from '../core/ledger';
import { MICROS } from './provider';

export const LEDGER_SQL = `
CREATE TABLE assist_spend (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  player TEXT REFERENCES players (id) ON DELETE SET NULL,
  reserved INTEGER NOT NULL,
  cost INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX assist_spend_day ON assist_spend (day);
CREATE INDEX assist_spend_player ON assist_spend (player);
CREATE TABLE assist_cap (id INTEGER PRIMARY KEY CHECK (id = 1), cap INTEGER NOT NULL);
`;

export const HARD_CAP = AI_DAILY_CAP * MICROS;

/** The operator's budget for AI help. `whole` names those who may spend all of it. */
export const assistPlan = (cap = HARD_CAP, whole = async (_: string) => false): LedgerPlan => ({
  name: 'assist',
  cap,
  owner: 'player',
  ownerValue: '(SELECT id FROM players WHERE id = ?)',
  // A maker's first call of the day may pass the share, so a low cap or a
  // costly model still allows one.
  allows: async (owner, used, micros, cap) =>
    used === 0 || used + micros <= cap * AI_MAKER_SHARE || (await whole(owner)),
});
