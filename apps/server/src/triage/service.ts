import { serviceKey } from '../core/app';

/** Present while a triage tool can read feedback. */
export const TRIAGE = serviceKey<{ reads: true }>('triage');
