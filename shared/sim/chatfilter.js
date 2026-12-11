// @ts-check
// Hides listed words in chat behind asterisks, before a line goes out to
// anyone. It runs in the sim, so the server and the offline valley agree.
// The lists live in ../data/badwords.js. A filter like this catches the
// common tricks (case, accents, repeated letters, 5h1t, f.u.c.k, f u c k) but
// not every spelling, and not cruelty in clean words: muting is for that.
import { BLOCKED, ALLOWED } from '../data/badwords.js';

/** Characters people swap in for a letter. */
const LOOKS = {
  a: 'a4@', b: 'b8', e: 'e3', g: 'g9', i: 'i1!|', l: 'l1|', o: 'o0', s: 's5$', t: 't7+', u: 'uv',
};
/** Cyrillic and Greek letters that look like Latin ones. */
const HOMOGLYPH = {
  'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'і': 'i', 'ї': 'i', 'ѕ': 's', 'ј': 'j',
  'α': 'a', 'β': 'b', 'ε': 'e', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x',
};
const esc = (c) => c.replace(/[\\\]^-]/g, '\\$&');
/** Each letter, repeated any number of times, or one of its look-alikes. */
const letters = (w) => [...w].map((c) => `[${esc(LOOKS[c] || c)}]+`).join('');
const PLURAL = '(?:[e3]?[s5$z]+)?';

/**
 * @param {string[]} blocked
 * @param {string[]} allowed
 */
export function makeFilter(blocked = BLOCKED, allowed = ALLOWED) {
  const whole = [], inside = [];
  for (const raw of blocked) {
    const w = String(raw).toLowerCase().trim();
    if (!w || w === '*') continue;
    if (w.endsWith('*')) inside.push(letters(w.slice(0, -1)));
    else whole.push(letters(w));
  }
  const wholeRe = whole.length ? new RegExp(`^(?:${whole.join('|')})${PLURAL}$`, 'u') : null;
  const insideRe = inside.length ? new RegExp(inside.join('|'), 'u') : null;
  const allowExact = new Set(), allowStart = [];
  for (const raw of allowed) {
    const w = String(raw).toLowerCase().trim();
    if (w.endsWith('*')) allowStart.push(w.slice(0, -1)); else if (w) allowExact.add(w);
  }

  /** @param {string} norm a token already folded by fold() */
  const bad = (norm) => {
    if (!norm) return false;
    const plain = norm.replace(/[^\p{L}]/gu, '');
    if (allowExact.has(plain) || allowStart.some((a) => plain.startsWith(a))) return false;
    return !!(wholeRe?.test(norm) || insideRe?.test(norm));
  };

  /**
   * The line with listed words replaced by one * per character.
   * @param {string} text
   */
  return function mask(text) {
    if (typeof text !== 'string' || !text) return '';
    /** @type {{s:number, e:number, norm:string, one:boolean}[]} */
    const toks = [];
    for (const m of text.matchAll(TOKEN)) {
      let s = m.index ?? 0, e = s + m[0].length;
      // a trailing "!" is punctuation, not an i
      while (e > s && /[!|+]/.test(text[e - 1])) e--;
      while (s < e && /[!|+]/.test(text[s])) s++;
      if (s >= e) continue;
      const norm = fold(text.slice(s, e));
      toks.push({ s, e, norm, one: [...norm].length === 1 });
    }
    /** @type {[number, number][]} */
    const hide = [];
    for (const t of toks) if (bad(t.norm)) hide.push([t.s, t.e]);
    // letters spelled out one at a time: "f u c k"
    for (let i = 0; i < toks.length;) {
      let j = i;
      while (j < toks.length && toks[j].one && (j === i || /^\s$/.test(text.slice(toks[j - 1].e, toks[j].s)))) j++;
      if (j - i >= 3 && bad(toks.slice(i, j).map((t) => t.norm).join(''))) for (let k = i; k < j; k++) hide.push([toks[k].s, toks[k].e]);
      i = Math.max(j, i + 1);
    }
    if (!hide.length) return text;
    hide.sort((a, b) => a[0] - b[0]);
    let out = '', at = 0;
    for (const [s, e] of hide) {
      if (s < at) continue;
      out += text.slice(at, s) + '*'.repeat([...text.slice(s, e)].length);
      at = e;
    }
    return out + text.slice(at);
  };
}

/** A word, possibly with look-alike symbols and inner dots or dashes: "sh!t", "f.u.c.k", "a$$". */
const TOKEN = /[\p{L}\p{N}\p{M}@$!|+]+(?:[._\-'`~]+[\p{L}\p{N}\p{M}@$!|+]+)*/gu;

/** Lower case, no accents, look-alike letters to Latin, no inner dots or dashes. @param {string} s */
function fold(s) {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[Ͱ-ϿЀ-ӿ]/g, (c) => HOMOGLYPH[c] || c)
    .replace(/[._\-'`~]/g, '');
}

/** The filter for the lists in badwords.js. */
export const maskBadWords = makeFilter();
