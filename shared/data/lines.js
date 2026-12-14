// @ts-check
// Things people and monsters say. Pure data, plain and a little wry: a line
// should make a player smile and wince at once. {name}, {prev}, {how} and
// {house} are filled in by shared/sim/talk.js.
import { BARKS_PASS, KEEPER_LINES_PASS } from './lines_pass.js';
import { BARKS_CAVES, KEEPER_LINES_CAVES } from './lines_caves.js';

/** What a monster mutters when it picks you out. Types not listed keep quiet. */
export const BARKS = {
  gorblet: ['Shiny!', 'Mine! Mine!', 'Gorb gorb gorb.', 'It has pockets!'],
  gorb: ['Hrrm. Snack.', 'You smell of soap.', 'Mother says hello.', 'Lunch walked in.'],
  gorb_shaman: ['The bones said you would come.', 'Hold still for the hex.', 'Smoke and gristle, take this one!'],
  gorb_brute: ['SMASH.', 'Little one. Flat one.', 'Brute hungry. You small.'],
  barrow_wight: ['Cold... so cold...', 'This hill is mine.', 'Lie down with us.'],
  ghoul: ['Fresh.', 'Still warm...', 'The grave can wait for you. I cannot.'],
  bog_wisp: ['Follow the light...', 'This way, this way...', 'Nearly home, nearly home...'],
  knocker: ['Knock knock.', 'Who digs in our rock?', 'Leave the vein be.', 'Tap, tap. Found you.'],
  spriggan: ['Off our wood!', 'Acorn for you!', 'Hee hee. Run.', 'Tell the oaks we got one.'],
  greenteeth: ['Come closer, pet.', 'Mind the water, dear.', 'Such pretty ankles.', 'Down you come.'],
  ...BARKS_PASS,
  ...BARKS_CAVES,
};

/** Share of monsters (of a type that talks) that say something on sight. */
export const BARK_CHANCE = 0.35;

/** Keepers, lair elites, the Mother and the risen: always say something. */
export const KEEPER_LINES = {
  ash_matriarch: ['The den is fed by fools. Come, be supper.', 'My pups have your scent now.'],
  broodkeeper: ['Who wakes the brood? You wake the brood.', 'Many mouths. All hungry.'],
  hexed_shaman: ['The circle is closed. You are inside it.', 'I saw you in the smoke last night. You died well.'],
  thorn_mother: ['Every root here is my finger.', 'Lie down. The briars will tuck you in.'],
  barrow_king: ['Who walks in my hall unbidden?', 'Kneel. Every crown needs a court.'],
  gorb_mother: ['MY CHILDREN. MY WARREN. MY SUPPER.', 'Another one for the nursery.'],
  revenant: ['I was {name}. I remember the way home.', 'Tell House {house} I am still walking.', 'It is cold where I went. Come and see.'],
  ...KEEPER_LINES_PASS,
  ...KEEPER_LINES_CAVES,
};

/** Said as a party goes below, by kind of delve. */
export const DELVE_LINES = {
  cave: ['Water drips somewhere ahead. Something else drips too.', 'The dark down here is thick enough to chew.'],
  crypt: ['Someone lit these candles. Recently.', 'The dead keep their own hours.'],
  glade: ['The air smells of honey, and of something under it.', 'The flowers turn to watch you pass.'],
  mine: ['Knock. Knock. Somewhere in the rock.', 'The old timbers groan. The knockers knock back.'],
};

/** In the old mines, every so often, from somewhere in the dark. */
export const KNOCKS = [
  'Knock... knock... knock.',
  'Something taps on the far side of the wall.',
  'Three knocks. Then quiet.',
  'The knocking stops. That is worse.',
  'Tap-tap. Tap. Tap-tap. It sounds like counting.',
];

/** The hearth's elders: who greets an heir coming home. */
export const ELDERS = { witch: 'Granny Mab', hunter: 'Warden Pike' };

/** What the elder says, by what the heir brings home. */
export const HOME_LINES = {
  witch: {
    haul: ['Look at the haul on you. The cauldron will sing tonight.', 'Full pockets and all your fingers. Good.', 'Put it in the stash before the cat finds it.'],
    hurt: ['You are leaking, dear. Sit by the fire.', 'Back with your skin mostly on. That counts.', 'Who did that to you? Never mind. Tea first.'],
    plain: ['Back again. The hearth kept your seat warm.', 'Kettle is on. It is always on.', 'The crows said you were coming. They exaggerate.'],
  },
  hunter: {
    haul: ['That is a proper bag. The Lodge eats well tonight.', 'Good haul. Drop it before you trip on it.', 'Stash it, then tell it to me twice.'],
    hurt: ['You look like the moor chewed on you. Sit.', 'Get that bound before you bleed on my floor.', 'Still standing. Barely counts, but it counts.'],
    plain: ['Back in one piece. Pike approves.', 'Boots off before the map table.', 'Fire is lit. Report when you have eaten.'],
  },
};

/** What the elder tells the next of the line. */
export const HEIR_LINES = {
  witch: [
    '{prev} {how}. The House is yours now, {name}. Do better, or at least do it louder.',
    '{prev} {how}. We buried what we could find. Welcome home, {name}.',
    '{prev} {how}. Their broom is by the door, {name}. Try to bring it back.',
  ],
  hunter: [
    '{prev} {how}. The Lodge drank to them. Your turn, {name}.',
    '{prev} {how}. Their name is on the wall now. Keep yours off it a while, {name}.',
    '{prev} {how}. Same boots, {name}. Different luck, I hope.',
  ],
};

/** Fill {name}-style blanks. @param {string} s @param {Record<string, string>} v */
export const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
