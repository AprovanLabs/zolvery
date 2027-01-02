import type { TriageFeedback } from 'zolvery/platform';
import { serviceKey } from '../core/app';
import type { FileBody } from '../core/http';

/** Where a reader fetches the screenshot of the feedback with this id. */
export type ShotPath = (id: number) => string;

/** Stored feedback for other features to read, without who sent it. */
export interface FeedbackInbox {
  /** Up to `limit` pieces after `id`, oldest first, and whether more follow. */
  after(
    id: number,
    limit: number,
    shot: ShotPath,
    mistakesOnly?: boolean,
  ): Promise<{ items: TriageFeedback[]; more: boolean }>;
  /** One piece, or null once it is gone. */
  get(id: number, shot: ShotPath): Promise<TriageFeedback | null>;
  /** The screenshot of one piece, a JPEG. */
  shot(id: number): Promise<FileBody | null>;
  /** Hears the id of each piece once it is committed. The sender's request waits for `fn`. */
  onAdded(fn: (id: number) => void): () => void;
}
export const FEEDBACK_INBOX = serviceKey<FeedbackInbox>('feedback-inbox');
