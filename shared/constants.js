// @ts-check
// Shared constants. Everything here is used by both the authoritative server
// simulation and the browser client, so keep it free of DOM / Node APIs.

export const VERSION = '0.3.0';
/** Layout generation of the valley. Saved positions from another generation are dropped. */
export const WORLD_GEN = 4;
/**
 * Shape of what the server saves (Houses, heirs, season and world state).
 * Bump it only for a change the loading code cannot read from older saves.
 * A server finding saves of another format refuses to start, so an automatic
 * deploy rolls back instead of breaking them; a full reset is then a choice
 * made on purpose (LINUXSERV/reset-valley.sh, or "wicked reset" on Windows).
 */
export const SAVE_FORMAT = 1;

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;
/** Server sends a snapshot every N ticks (20Hz / 2 = 10Hz). */
export const SNAPSHOT_EVERY = 2;
/** Radius around a player inside which entities are replicated. */
export const INTEREST_RADIUS = 42;

export const WITCH = 'witch';
export const HUNTER = 'hunter';
/** @type {('witch'|'hunter')[]} */
export const FACTIONS = [WITCH, HUNTER];
export const enemyOf = (/** @type {string} */ f) => (f === WITCH ? HUNTER : WITCH);

export const FACTION_INFO = {
  witch: { name: 'Witches', single: 'Witch', people: 'Manakind', plural: 'witches', home: 'Hollowmere' },
  hunter: { name: 'Hunters', single: 'Hunter', people: 'the Helsings', plural: 'hunters', home: 'Gallowford' },
};

/** Everyone sees the same distance. Autobattle engages inside it. */
export const SIGHT_RANGE = 9;
/** How close a grudge's heir must be to show on the map and warn you. */
export const GRUDGE_NEAR = 70;
/** Season soft cap. XP past it converts to renown for the House. */
export const LEVEL_CAP = 25;
export const PARTY_MAX = 4;
export const BAG_SLOTS = 16;

/*
 * The valley runs along Z. Witch haven sits at negative Z, Hunter haven at
 * positive Z. Five bands, mirrored around the contested middle:
 *
 *   z: -630 ── -405 ──────── -112 ────── 112 ─────── 405 ── 630
 *      Witch     Witch         Contested     Hunter      Hunter
 *      Haven     Frontier                    Frontier    Haven
 *
 * The outline is an asymmetric pill (see shared/shape.js): rounded ends, a
 * meandering spine, a narrow contested waist and side lobes. The big lobe on
 * each side of its own frontier is a Hinterland: warded PvE country only that
 * faction can enter.
 */
export const VALLEY = {
  half: 630,
  havenEdge: 405,
  frontierEdge: 112,
  /** Widest |x| the old outline ever reaches. The world generator draws from it: never change it. */
  maxX: 308,
  /** Widest |x| the maps show: the passes climb further out (rev23). */
  mapX: 360,
};

export const ZONES = [
  { key: 'witch_haven', name: 'Hollowmere Haven', short: 'Haven', band: 'haven', side: WITCH },
  { key: 'witch_frontier', name: 'Witchwood Frontier', short: 'Frontier', band: 'frontier', side: WITCH },
  { key: 'contested', name: 'The Ashen Contested', short: 'Contested', band: 'contested', side: null },
  { key: 'hunter_frontier', name: 'Gallow Moor Frontier', short: 'Frontier', band: 'frontier', side: HUNTER },
  { key: 'hunter_haven', name: 'Gallowford Haven', short: 'Haven', band: 'haven', side: HUNTER },
];

/** What a death means, relative to the victim's own side of the valley. */
export const RULINGS = {
  safe: { name: 'Sheltered', text: 'Knocked out. You wake at the hearth with nothing lost.' },
  fallen: { name: 'Fallen, not slain', text: 'Your bag is dropped where you fell. The heir lives, wounded.' },
  slain: { name: 'Death is final', text: 'This heir dies. The line passes to the next of your House.' },
};

export const TOWN_Z = 558;

/**
 * The valley's year (shared/sim/calendar.js): spring, summer, autumn and
 * winter over one real week, on the server's local midnights. A separate
 * clock from the competitive Season above.
 */
export const CALENDAR = {
  /** Local day number (as in well.js dayOf) of the first day of year 1: Monday 7 December 2026. */
  epochDay: 20794,
  /** Length of a calendar day in ms. Shorter than a real day only for testing (server env CALENDAR_DAY_MINUTES). */
  dayMs: 86400000,
  /** Each year's roll for a long freeze (2 summer, 3 winter, 1 spring, 1 autumn). Never two years running. */
  longFreezeChance: 0.25,
  /** Changes which years roll a long freeze. With 20, year 2 (from 14 Dec 2026) is a normal year and year 3 a long freeze. */
  salt: 20,
};


export const SEASON_DEFAULTS = {
  /** Seconds. Local prototype seasons are short so the whole loop is visible. */
  length: 45 * 60,
  /** XP multiplier. Unset = scaled to season length (45 min = 1, 12 h = 0.1 floor) so long seasons pace like short ones. */
  xpRate: 0,
  firstRaid: 5 * 60,
  raidEvery: 8 * 60,
  raidLength: 150,
  /**
   * true: each season is one part of the valley's year (calendar.js), so it
   * ends when spring turns to summer and so on, on the real clock, and length
   * is ignored. false: a fixed length of game time (offline play, tests).
   */
  calendar: false,
  /**
   * Raid Night at set local times of day (minutes after midnight), instead of
   * firstRaid/raidEvery. null = on the timer (offline play, tests).
   * @type {number[]|null}
   */
  raidAt: null,
};
