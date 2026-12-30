// AI help in the editor. Money is in US dollars.
import type { CheckReport } from './editor';

/** The most AI help may spend in one platform day, across all makers. */
export const AI_DAILY_CAP = 2;
export const PROMPT_MAX = 2000;

/** `GET /api/assist` */
export interface AssistStatus {
  /** False when this server has no model configured. */
  enabled: boolean;
  /** True when today's budget is used up. */
  spent: boolean;
  /** When the budget renews, in epoch milliseconds. */
  renewsAt: number;
}

/** `POST /api/assist/games/:id`. The answer is an `AssistJob` to poll. */
export interface AssistRequest {
  prompt: string;
  /** The draft the maker is looking at. */
  seq: number;
}

/** One file a proposal changes. Null means the file doesn't exist on that side. */
export interface FileChange {
  path: string;
  before: string | null;
  after: string | null;
}

/** `GET /api/assist/jobs/:job`. `POST .../cancel` drops it. */
export interface AssistJob {
  id: string;
  /** The draft's `seq` the proposal applies to. */
  seq: number;
  status: 'thinking' | 'checking' | 'done' | 'failed';
  /** What the proposal does, or why there is none. */
  summary?: string;
  /** Present only when the proposal passed the publish checks. */
  changes?: FileChange[];
  report?: CheckReport;
  error?: string;
}

/** `GET /api/assist/budget` and `POST` with `{ cap }`. Moderators only. */
export interface AssistBudget {
  enabled: boolean;
  model: string | null;
  /** Today's cap, at most `AI_DAILY_CAP`. */
  cap: number;
  spent: number;
  /** Held for calls in progress. */
  reserved: number;
  calls: number;
  renewsAt: number;
}
