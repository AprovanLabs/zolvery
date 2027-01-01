export type Sign = 'coin' | 'point' | 'draw';
const SIGNS: Record<Sign, string> = {
  coin: 'M12 2.5a9.5 9.5 0 1 0 .01 0zM12 8a4 4 0 1 0 .01 0z',
  point: 'M12 2.5l2.9 6.2 6.8.8-5 4.7 1.3 6.7L12 17.6l-6 3.3 1.3-6.7-5-4.7 6.8-.8z',
  draw: 'M9 6h10v15H9zM5 17V3h10',
};

export function Mark({ of }: { of: Sign }) {
  return (
    <svg className="oh-mark" data-of={of} viewBox="0 0 24 24" aria-hidden="true">
      <path d={SIGNS[of]} />
    </svg>
  );
}
