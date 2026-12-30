// API tokens: revocable credentials for the CLI and other programs.
import type { Scope } from './can';

/** A credential sent as `Authorization: Bearer`. Listed by `GET /api/tokens`. */
export interface TokenInfo {
  id: string;
  name: string;
  scope: Scope;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
}

/** `POST /api/tokens` */
export interface CreateToken {
  name?: string;
  scope: Scope;
}

/** The answer of `POST /api/tokens`. The token is shown once. */
export interface NewToken extends TokenInfo {
  token: string;
}

export const TOKEN_PREFIX = 'zlv_';
export const TOKEN_NAME_MAX = 40;
