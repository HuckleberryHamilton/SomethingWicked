// @ts-check
// The page's files, sent small: brotli or gzip, an ETag so a file the browser
// already has costs a few bytes, and a year's keep for files named by build.
// The server sits behind a home line, so what it does not send is the point.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';

const gzip = promisify(zlib.gzip), brotli = promisify(zlib.brotliCompress);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon',
};
const TEXT = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg']);

/**
 * Files read once and kept, whole and compressed, until they change on disk.
 * @typedef {{mtime:number, size:number, tag:string, raw:Buffer, br?:Promise<Buffer>, gz?:Promise<Buffer>}} Entry
 */
export class StaticFiles {
  constructor() { /** @type {Map<string, Entry>} */ this.files = new Map(); }

  /** @param {string} file @returns {Promise<Entry|null>} null when there is no such file */
  async entry(file) {
    const st = await fs.promises.stat(file).catch(() => null);
    if (!st || !st.isFile()) return null;
    const have = this.files.get(file);
    if (have && have.mtime === st.mtimeMs && have.size === st.size) return have;
    const raw = await fs.promises.readFile(file);
    const e = { mtime: st.mtimeMs, size: st.size, tag: createHash('sha256').update(raw).digest('base64url').slice(0, 16), raw };
    this.files.set(file, e);
    return e;
  }

  /**
   * Answer a GET or HEAD for `file`.
   * @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res
   * @param {string} file @param {Record<string, string>} base headers every answer carries
   * @param {boolean} forever may the browser keep it without asking again?
   */
  async send(req, res, file, base, forever) {
    const e = await this.entry(file);
    if (!e) { res.writeHead(404, { ...base, 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    const ext = path.extname(file);
    /** @type {Record<string, string|number>} */
    const head = {
      ...base,
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': forever ? 'public, max-age=31536000, immutable' : 'no-cache',
      ETag: `W/"${e.tag}"`,
    };
    if (TEXT.has(ext)) head.Vary = 'Accept-Encoding';
    if (String(req.headers['if-none-match'] || '').includes(`"${e.tag}"`)) { res.writeHead(304, head); res.end(); return; }
    let body = e.raw;
    if (TEXT.has(ext) && e.raw.length > 500) {
      const can = String(req.headers['accept-encoding'] || '');
      if (/\bbr\b/.test(can)) {
        body = await (e.br ||= brotli(e.raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: e.raw.length } }));
        head['Content-Encoding'] = 'br';
      } else if (/\bgzip\b/.test(can)) {
        body = await (e.gz ||= gzip(e.raw, { level: 9 }));
        head['Content-Encoding'] = 'gzip';
      }
    }
    head['Content-Length'] = body.length;
    res.writeHead(200, head);
    res.end(req.method === 'HEAD' ? undefined : body);
  }
}
