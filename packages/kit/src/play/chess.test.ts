import { expect, it } from 'vitest';
import { CHESS_START, chessCell, chessPosition, chessSquare, readChessFen } from './chess';

it('names squares', () => {
  expect(chessCell('a8')).toBe(0);
  expect(chessSquare(chessCell('e4'))).toBe('e4');
  expect(chessCell('i9')).toBe(-1);
});

it('plays and takes back moves', () => {
  const pos = chessPosition();
  expect(pos.moves()).toHaveLength(20);
  expect(pos.piece(chessCell('e1'))).toEqual({ kind: 'king', side: 0 });
  expect(pos.move(42)).toBeNull();
  expect(pos.play('e2e5')).toBe(false);
  for (const m of ['f2f3', 'e7e5', 'g2g4']) pos.play(m);
  expect(pos.notation('d8h4')).toBe('Qh4#');
  expect(pos.mates().map((m) => m.name)).toEqual(['d8h4']);
  pos.play('d8h4');
  expect(pos.mated()).toBe(true);
  pos.undo();
  expect(pos.mated()).toBe(false);
});

it('writes standard notation', () => {
  const pos = chessPosition('4k3/P7/8/8/8/8/8/R3K2R w KQ - 0 1');
  expect(pos.notation('e1g1')).toBe('O-O');
  expect(pos.notation('e1c1')).toBe('O-O-O');
  expect(pos.notation('a7a8q')).toBe('a8=Q+');
  expect(chessPosition('4k3/8/8/8/8/8/8/R4RK1 w - - 0 1').notation('a1c1')).toBe('Rac1');
});

it('finds forced mates within a budget', () => {
  const pos = chessPosition('6k1/q1rb1r2/1p2p1pR/pP1pP3/P2P4/2B3P1/5PK1/7R w - - 0 1');
  expect(pos.forcing(2)?.map((m) => m.name)).toEqual(['h6h8']);
  expect(pos.forcing(2, { nodes: 10 })).toBeNull();
});

it('checks positions from outside', () => {
  expect(readChessFen(CHESS_START)).toBe(CHESS_START);
  expect(readChessFen('4k3/8/8/8/8/8/8/4K3 w KQkq -')).toBe('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  for (const bad of [
    7,
    'nonsense',
    '8/8/8/8/8/8/8/4K3 w - -',
    '4k3/8/8/8/8/8/8/4K2P w - -',
    '4k3/8/8/8/8/8/8/K3R3 w - -',
    '4k3/9/8/8/8/8/8/4K3 w - -',
  ])
    expect(readChessFen(bad)).toBeNull();
});
