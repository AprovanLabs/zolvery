import { describe, expect, it } from 'vitest';
import type { Outcome } from '../api';
import { SendGate } from './send';

const tick = () => new Promise((r) => setTimeout(r, 0));

function rig() {
  const gate = new SendGate();
  const replies: ((o: Outcome) => void)[] = [];
  const heard: Outcome[] = [];
  const press = (seq: number, alone = true) =>
    gate.send(
      () => new Promise((r) => replies.push(r)),
      seq,
      alone,
      (o) => heard.push(o),
    );
  return { replies, heard, press };
}

describe('send gate', () => {
  it('drops presses until the move is answered', async () => {
    const { replies, heard, press } = rig();
    press(3);
    press(3);
    expect(replies).toHaveLength(1);
    replies[0]({ ok: false, reason: 'No' });
    await tick();
    expect(heard).toEqual([{ ok: false, reason: 'No' }]);
    press(3);
    expect(replies).toHaveLength(2);
  });

  it('lets the next move through once the new position shows', async () => {
    const { replies, heard, press } = rig();
    press(3);
    press(4);
    expect(replies).toHaveLength(2);
    replies[0]({ ok: true });
    await tick();
    press(4);
    expect(replies).toHaveLength(2);
    replies[1]({ ok: true });
    await tick();
    expect(heard).toEqual([{ ok: true }]);
  });

  it('waits for the answer while other seats may move too', () => {
    const { replies, press } = rig();
    press(3, false);
    press(4, false);
    expect(replies).toHaveLength(1);
  });
});
