import { defineSummary } from 'zolvery';
import { CATEGORIES, filled, type Sheet, total } from './sheet';

export default defineSummary<{ sheets: Sheet[] }>((v, { result }) => ({
  scores: v.sheets.map(total),
  unit: 'points',
  note: result
    ? undefined
    : `Round ${Math.min(CATEGORIES.length, Math.min(...v.sheets.map(filled)) + 1)} of ${CATEGORIES.length}`,
}));
