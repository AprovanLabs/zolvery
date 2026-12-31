import { type Actor, type AssistStatus, can } from 'zolvery/platform';
import { api, shared } from '../app/api';

const held = shared((_key: string) => api<AssistStatus>('/assist'));

/** What AI help offers this player. A page and the parts inside it ask together. */
export const assistStatus = (a: Actor) => held.get(`${a.id}:${a.plan ?? ''}`);
export const forgetStatus = held.forget;
export const mayAsk = (a: Actor) => can(a, 'ai.use');
