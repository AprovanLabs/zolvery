import { defineMini, miniGrid, miniSteps, miniTravel, type Steps } from 'zolvery';
import { cantDig, cantFill, g, type Hill, heightsAfter, type Scoop, SIZE, wetness } from './hill';

export default defineMini<Hill & Steps<Scoop>>({
  voiceOnly: true,
  view(s, { myTurn, result }) {
    const heights = heightsAfter(s, s.steps);
    const wet = wetness(heights, s.spring);
    const n = s.steps.length;
    const spare = s.scoops - n;
    const dig = (i: number) => cantDig(s, heights, i).replace(/\.$/, '');
    const fill = (i: number) => cantFill(s, heights, i).replace(/\.$/, '');
    const play = miniTravel({
      rows: SIZE,
      cols: SIZE,
      live: myTurn && !result && spare > 0,
      move: ['step', [[n, [['$mini.0', '$mini.1']]]]],
      pieces: g.cells
        .filter((i) => !dig(i))
        .map((at) => ({ at, about: [`height ${heights[at]}`] })),
      reach: g.cells.filter((i) => !fill(i)),
      carry: 'earth',
      ask: 'Where should the earth go?',
      words: [
        'scoop',
        'spill',
        'dig',
        'dump',
        'pile',
        'pour',
        'carry',
        'lower',
        'raise',
        'dirt',
        'soil',
        'ground',
        'mud',
        'sand',
        'land',
        'shovel',
      ],
      noFrom: dig,
      noTo: fill,
      cant: 'Move the earth to another square',
    });
    const dry = s.fields.filter((i) => !wet[i]).length;
    const flooded = s.cottages.filter((i) => wet[i]).length;
    return {
      prompt: result
        ? ''
        : spare > 0
          ? 'Move earth from one square to another'
          : 'No scoops left. Undo one to try again',
      a11y: {
        label: `${spare} of ${s.scoops} scoops left`,
        about: [
          `${dry} of ${s.fields.length} fields dry`,
          flooded > 0 && `${flooded} cottages flooded`,
        ],
      },
      parts: [
        {
          a11y: 'Hillside',
          ...miniGrid(SIZE, SIZE, (i) => {
            const kind =
              i === s.spring
                ? 'spring'
                : s.fields.includes(i)
                  ? 'field'
                  : s.cottages.includes(i)
                    ? 'cottage'
                    : 'ground';
            return {
              a11y: `${play.name(i)}, ${kind}, height ${heights[i]}${wet[i] ? ', wet' : ''}`,
            };
          }),
        },
      ],
      moves: play.moves,
      cues: play.cues,
      ...miniSteps(s),
    };
  },
});
