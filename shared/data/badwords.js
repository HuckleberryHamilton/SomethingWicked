// @ts-check
// Words the chat filter hides behind asterisks. Edit these lists freely; the
// server picks them up on its next restart.
//
// How an entry matches (case, accents, repeated letters and look-alikes such
// as 4 for a, 1 or ! for i, 0 for o, 5 or $ for s are all handled for you):
//   'ass'     a plain word is hidden only when it stands alone, or with a
//             plural s/es: "ass", "asses", "A$$". Never "class" or "pass".
//   'fuck*'   a word ending in * is hidden anywhere inside a longer word too:
//             "fucking", "motherfucker". Use it only for words that never
//             appear inside innocent ones.
//
// ALLOWED lists innocent words that a * entry would otherwise catch. A word
// ending in * there allows every word that starts with it ("snigger*" allows
// "sniggering").

/** @type {string[]} */
export const BLOCKED = [
  // swearing
  'fuck*', 'fuk', 'fuks', 'fck', 'fcking', 'fuq', 'shit*', 'cunt*', 'bitch*', 'bastard*', 'asshole*', 'arsehole*',
  'ass', 'arse', 'jackass', 'dumbass', 'dickhead*', 'dick', 'cock', 'piss*', 'twat*', 'wank*', 'bollock*',
  'slut*', 'whore*', 'pussy', 'pussies', 'cum', 'cumshot*', 'porn*', 'tits', 'titties', 'boobs', 'anal',
  'rape', 'raped', 'rapes', 'raping', 'rapist',
  // slurs
  'nigger*', 'nigga*', 'faggot*', 'fag', 'kike', 'spic', 'tranny', 'trannies', 'retard*',
];

/** @type {string[]} */
export const ALLOWED = [
  'scunthorpe', 'shiitake*', 'shitake*', 'snigger*', 'swank*', 'retardant*',
];
