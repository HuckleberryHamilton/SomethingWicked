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
  res: 1,
  names: true,
  sound: true,
  zoom: 1,
  auto: true,
  shadows: true,
  fx: 'full',
};

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...(store.get('settings') || {}) };
}
