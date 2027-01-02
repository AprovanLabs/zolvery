import { defineSummary } from 'zolvery';
import type { View } from './rules';

export default defineSummary<View>((v) => ({ scores: v.left, unit: 'cards left' }));
