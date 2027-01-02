import { video } from 'kit';
import { writeSteps } from 'zolvery';
import { beam, board } from 'repo/games/sun-on-loan/rules';
import { draw, lastPushes, push } from './shared/jan1-puzzles';

const garden = (content: string, before: string) => push(board, content, ['.z-cells'], before);

export default video({
  hook: 'Push a mirror to shine light on every flower',
  caption: 'Each mirror turns the sunbeam a quarter turn. Line them up so one beam reaches every flower.',
  takes: {
    a: garden('.v.*#./....../@..*../...rf./..*.../#.....', 'rrrdurrdlll'),
    b: garden('.#..../....../...r.</.*f.../...*.*/..@#..', 'ururulld'),
  },
  parts: [
    { take: 'a', say: 'Which mirror do you push?', cap: 'Push the left one down to reach all 3' },
    { take: 'b', head: 'One flower is lit and two are still dark', say: 'Which mirror moves this time?', cap: 'The lower one keeps that flower lit' },
  ],
  find: {
    // Endings where another push also lights a new flower but leaves one dark.
    ends() {
      for (const { room, from, win, others, before } of lastPushes(board, 'sun-on-loan')) {
        const lit = beam(room, from).lit;
        const decoy = others.find((s) => s.block !== win.block && s.steps.length <= 5 && beam(room, s.to).lit.some((i) => !lit.includes(i)));
        if (!decoy || win.steps.length > 4 || room.cols > 6 || room.rows > 6) continue;
        console.log(room.text, before, writeSteps(win.steps), 'decoy', writeSteps(decoy.steps), 'lit', lit.length);
        console.log(draw(room, [from, win.to, decoy.to], (p, i) => (room.floor[i] === '.' && beam(room, p).cells.includes(i) ? ':' : room.floor[i])));
      }
    },
  },
});
