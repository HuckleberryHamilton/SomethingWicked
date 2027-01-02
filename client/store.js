// @ts-check
// localStorage that never throws (private mode, sandboxed frames, quotas).

const PREFIX = 'wh.';

export const store = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(PREFIX + key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  del(key) {
    try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ }
  },
};

export const DEFAULT_SETTINGS = {
  hand: 'right',
  fps: 30,
  res: 'auto',
  names: true,
  sound: true,
  music: true,
  zoom: 1,
  auto: true,
  shadows: true,
  /** rev27: 'rich' (glow, contact shade, grade, mist), 'full' (the look before rev27) or 'lite' */
  fx: 'rich',
  chat: true,
  wind: true,
  /** scenery size variety, 0..1.5 (the Options slider) */
  scenery: 1,
  /** tall scenery between the camera and you dissolves */
  seeThru: true,
  kbd: 'game',
  /** the frame meter in the corner (fps, frame time, slow frames), for playtests */
  meter: false,
  /** rev25: a tap on the ground walks you there: 'always', 'fight' (not in fights) or 'never' */
  tapWalk: 'never',
  v: 3,
};

export function loadSettings() {
  const s = { ...DEFAULT_SETTINGS, ...(store.get('settings') || {}) };
  // v2: sharpness became automatic by default; the old default (1) moves over
  if (!s.v) { if (s.res === 1) s.res = 'auto'; s.v = 2; }
  // v3 (rev27): Full was the best look before Rich; everyone on it moves up once
  if (s.v < 3) { if (s.fx === 'full') s.fx = 'rich'; s.v = 3; }
  return s;
}
