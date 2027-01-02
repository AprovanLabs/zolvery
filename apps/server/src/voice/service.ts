import type { VoiceReader } from 'zolvery/platform';
import { serviceKey } from '../core/app';

export interface Voice {
  /** Who reads players' words, while anyone can play by voice. */
  offered(): VoiceReader | null;
  /** Whether anyone can also move around the app by voice. */
  navigates(): boolean;
  /** Whether that is offered on the website alone. */
  navigatesOnWeb(): boolean;
  /** Whether totals of use go to PostHog. */
  reporting: boolean;
}
export const VOICE = serviceKey<Voice>('voice');
