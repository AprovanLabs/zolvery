import { type MapChart, type MapLine, type MapPin, RegionMap, useData } from 'zolvery';
import type { City } from './trip';

export interface Pin {
  city: City;
  kind: 'start' | 'end' | 'stop' | 'best' | 'other';
  n?: number;
}

const LOOKS: Record<Pin['kind'], Partial<MapPin>> = {
  start: { shape: 'bullseye', size: 10 },
  end: { shape: 'square', size: 9 },
  stop: { tone: 'accent', size: 12 },
  best: { shape: 'ring', size: 7 },
  other: { faint: true, size: 7 },
};

export function TripMap({
  region,
  label,
  pins,
  route,
  ideal,
}: {
  region: string;
  label: string;
  pins: Pin[];
  route: City[];
  ideal?: City[];
}) {
  const chart = useData<MapChart>(`maps/${region}`);
  const lines: MapLine[] = [{ path: route }];
  if (ideal) lines.push({ path: ideal, dashed: true, className: 'c-ideal' });
  return (
    <RegionMap
      chart={chart}
      label={label}
      lines={lines}
      pins={pins.map((p) => ({
        ...p.city,
        ...LOOKS[p.kind],
        mark: p.n,
        kind: p.kind,
        className: 'c-pin',
      }))}
    />
  );
}
