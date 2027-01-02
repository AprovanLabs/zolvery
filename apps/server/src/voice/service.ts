import type { VoiceReader } from 'zolvery/platform';
import { serviceKey } from '../core/app';

export interface Voice {
  /** Who reads players' words, while anyone can play by voice. */
  offered(): VoiceReader | null;
  /** Whether totals of use go to PostHog. */
  reporting: boolean;
}
export const VOICE = serviceKey<Voice>('voice');
