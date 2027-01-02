// Playing by voice. The question and answer themselves are in `zolvery/voice`.
import type { Manifest } from '../runtime/protocol';
import type { VoiceAsk, VoiceDecision } from '../voice/decide';
import type { AssistBudget } from './assist';

/** The release flag, as `Session.flags` lists it. */
export const VOICE_FLAG = 'zolvery-voice';
/** Releases voice navigation around the whole app, for those who also have `VOICE_FLAG`. */
export const NAVIGATE_FLAG = 'zolvery-voice-navigation';

/** `POST /api/voice/decide`. The server fills in the game's name and rules. */
export interface VoiceRequest extends Pick<VoiceAsk, 'heard' | 'situation' | 'choices'> {
  /** The game's slug, or null for a command that moves around the app. */
  game: string | null;
  /** Who the player agreed may read it. The server refuses any other. */
  reader: VoiceReader;
}
export type VoiceReply = VoiceDecision;

/** Who reads the words a player says. */
export type VoiceReader = 'typesafe' | 'openrouter' | 'own';

/**
 * Whether an account has voice control on, in every game and on every device.
 * `POST /api/voice` changes it and answers the same.
 */
export interface VoiceSetting {
  /** The account it belongs to. */
  account: string;
  on: boolean;
}

/** `GET /api/voice`, with `?game=<slug>` to ask about one game. */
export interface VoiceSetup extends VoiceSetting {
  reader: VoiceReader;
  /** Commands left today. */
  left: number;
  /** Whether the game asked about describes its moves. */
  offered?: boolean;
}

/** Whether a game's kind of play suits spoken moves. */
export const suitsVoice = (m: Manifest) => !m.realtime && !m.group;

/** `GET /api/voice/budget` and `POST` with `{ cap }`. Moderators only. */
export interface VoiceBudget extends AssistBudget {
  /** Accounts that used it today. */
  players: number;
  /** Commands one account may send a day. */
  perPlayer: number;
  /** The last 30 days, today included. */
  month: { calls: number; spent: number };
  /** Whether totals go to PostHog. */
  reporting: boolean;
}

/** Who reads a player's words, as a sentence names them. */
export const VOICE_READERS: Record<VoiceReader, string> = {
  typesafe: 'OpenRouter, which passes them to a TypeSafe AI model',
  openrouter: 'OpenRouter, which passes them to an AI model provider',
  own: 'an AI model we run ourselves',
};
