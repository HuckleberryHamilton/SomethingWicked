// @ts-check
// rev10: what the monsters and keepers of the mountain passes (built by the PASS half) say.
// Spread into BARKS and KEEPER_LINES in shared/data/lines.js.

/** @type {Record<string, string[]>} */
export const BARKS_PASS = {
  frostling: ['Cold hands! Cold feet!', 'Hail on your head!', 'Snow in your boots!', 'Up here you are ours.'],
  frost_wolf: ['The snow keeps no secrets.', 'Run. We like it when you run.'],
};
/** @type {Record<string, string[]>} */
export const KEEPER_LINES_PASS = {
  cailleach: ['I made these hills with my heel. I can unmake you.', 'Winter is mine. So are you.', 'Sit by my fire? There is no fire.'],
  grey_man: ['Behind you.', 'You heard the steps behind you. You always do.', 'The mist was here first.'],
};

/** Feed lines and toasts for the pass. */
export const PASS_TEXT = {
  wakes: { cailleach: 'Something stands up on Gammer\'s Seat.', grey_man: 'Something stands up on Gaffer\'s Pike.' },
  sleeps: { cailleach: 'The Cailleach sits down in the snow again.', grey_man: 'The Grey Man is a stone in the mist again.' },
  beacon: (pass) => `The ${pass} beacon is lit.`,
  climbers: [
    { name: 'Ned Harrow', line: 'Ned Harrow, who went up after his sheep and never came down.' },
    { name: 'Moll Tanner', line: 'Moll Tanner, who carried letters over the top for a penny each.' },
    { name: 'a stranger', line: 'No one knows this one. The boots are fine, and very far from home.' },
  ],
  nest: 'A raven\'s feather, black as the inside of a well. The ravens watch you put it in your bag.',
};
