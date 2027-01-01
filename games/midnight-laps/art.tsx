import { Figure } from 'zolvery';
import { RUNNERS } from './laps';

export const Animal = ({ who }: { who: number }) => (
  <Figure art={RUNNERS[who].name.toLowerCase()} className="l-art" />
);

export const Print = () => <Figure art="print" still className="l-print" />;
