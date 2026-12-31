// @ts-check
// Minimal RFC 6455 WebSocket server on top of node:http: text and binary
// messages, ping/pong and close; enough for a game protocol with no dependencies.
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const MAX_FRAME = 64 * 1024;

export function acceptKey(key) {
  return createHash('sha1').update(key + GUID).digest('base64');
}

/** One connected socket. Emits 'message' (a string, or a Buffer for a binary message) and 'close'. */
export class WsConn extends EventEmitter {
  /** @param {import('node:net').Socket} sock @param {string} ip */
  constructor(sock, ip) {
    super();
    this.sock = sock;
    this.ip = ip;
    this.buf = Buffer.alloc(0);
    this.open = true;
    /** a message still arriving in pieces, and whether it is binary */
    this.frag = null;
    this.fragBin = false;
    /** when anything last arrived, pongs included (the shard drops a socket gone silent) */
    this.heard = Date.now();
    sock.setNoDelay(true);
    sock.on('data', (d) => this.onData(d));
    sock.on('close', () => this.finish());
    sock.on('error', () => this.finish());
  }

  onData(d) {
    this.heard = Date.now();
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    if (this.buf.length > MAX_FRAME * 2) return this.close(1009);
    while (this.open) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0;
      const op = b[0] & 0x0f;
      const masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; const hi = b.readUInt32BE(2); len = b.readUInt32BE(6); if (hi) return this.close(1009); off = 10; }
      if (len > MAX_FRAME) return this.close(1009);
      if (!masked) return this.close(1002); // clients must mask
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4);
      const payload = Buffer.allocUnsafe(len);
      b.copy(payload, 0, off + 4, off + 4 + len);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.buf = b.subarray(off + 4 + len);
      if (op === 0x8) return this.close(1000);
      if (op === 0x9) { this.frame(0xa, payload); continue; }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x2 || op === 0x0) {
        // a piece with nothing to continue, or a new message inside another
        if ((op === 0x0) !== (this.frag !== null)) return this.close(1002);
        if (op) this.fragBin = op === 0x2;
        if (!fin) { this.frag = this.frag ? Buffer.concat([this.frag, payload]) : payload; if (this.frag.length > MAX_FRAME) return this.close(1009); continue; }
        const msg = this.frag ? Buffer.concat([this.frag, payload]) : payload;
        this.frag = null;
        this.emit('message', this.fragBin ? msg : msg.toString('utf8'));
        continue;
      }
      return this.close(1002);
    }
  }

  /** Header and payload in one write, so a small message is one packet. @param {number} op @param {Uint8Array} payload */
  frame(op, payload) {
    if (!this.open) return;
    const len = payload.length, head = len < 126 ? 2 : len < 65536 ? 4 : 10;
    const out = Buffer.allocUnsafe(head + len);
    out[0] = 0x80 | op;
    if (head === 2) out[1] = len;
    else if (head === 4) { out[1] = 126; out.writeUInt16BE(len, 2); }
    else { out[1] = 127; out.writeUInt32BE(0, 2); out.writeUInt32BE(len, 6); }
    out.set(payload, head);
    this.sock.write(out);
  }

  /** @param {string|Uint8Array} msg text, or bytes for a binary message */
  send(msg) { if (typeof msg === 'string') this.frame(0x1, Buffer.from(msg, 'utf8')); else this.frame(0x2, msg); }

  /** Ask the other end to answer; browsers do it by themselves. */
  ping() { this.frame(0x9, Buffer.alloc(0)); }

  /** Bytes queued in the kernel buffer; used to drop snapshots for slow clients. */
  get backlog() { return this.sock.writableLength; }

  close(code = 1000) {
    if (!this.open) return;
    const p = Buffer.alloc(2);
    p.writeUInt16BE(code);
    try { this.frame(0x8, p); } catch { /* ignore */ }
    // end() lets the close frame (and anything sent just before it) reach the
    // client; the socket is torn down a moment later if the client never answers
    this.sock.end();
    this.finish(true);
  }

  finish(graceful = false) {
    if (!this.open) return;
    this.open = false;
    this.emit('close');
    if (graceful) setTimeout(() => this.sock.destroy(), 1000).unref();
    else this.sock.destroy();
  }
}

/**
 * Attach to an http.Server. `onConn(conn, req)` is called for each upgrade
 * on `path`.
 */
export function attachWs(server, path, onConn, opts = {}) {
  const allowed = opts.origins || null;
  server.on('upgrade', (req, sock) => {
    const url = new URL(req.url || '/', 'http://x');
    if (url.pathname !== path) { sock.destroy(); return; }
    const key = req.headers['sec-websocket-key'];
    if (!key || req.headers.upgrade?.toLowerCase() !== 'websocket') { sock.destroy(); return; }
    if (allowed && req.headers.origin && !originAllowed(req.headers.origin, allowed)) {
      sock.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      sock.destroy();
      return;
    }
    sock.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
    );
    // X-Forwarded-For is only believed behind a proxy you have said you run
    // (TRUST_PROXY=1); otherwise any client could claim any address. Take the
    // last address: that is the one our own proxy added. Earlier ones were
    // sent by the client (or a proxy we do not run) and can be anything.
    const fwd = opts.trustProxy ? clientIp(req.headers['x-forwarded-for']) : '';
    const ip = fwd || String(req.socket.remoteAddress || '');
    onConn(new WsConn(sock, ip), req);
  });
}

/**
 * Is this page origin on the list? An entry may start with a wildcard label,
 * like `https://*.trycloudflare.com`: that matches any name ending in
 * `.trycloudflare.com` on that scheme, with no port (a quick tunnel's address
 * changes every time it starts).
 * @param {string} origin
 * @param {string[]} allowed
 */
export function originAllowed(origin, allowed) {
  for (const a of allowed) {
    if (a === origin) return true;
    const m = /^(https?):\/\/\*\.([a-z0-9.-]+)$/i.exec(a);
    if (!m) continue;
    const o = /^(https?):\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)*)$/i.exec(origin);
    if (o && o[1].toLowerCase() === m[1].toLowerCase() && o[2].toLowerCase().endsWith('.' + m[2].toLowerCase())) return true;
  }
  return false;
}

/**
 * The client address our own proxy put in X-Forwarded-For: its last entry.
 * @param {string | string[] | undefined} header
 */
export function clientIp(header) {
  const all = (Array.isArray(header) ? header.join(',') : String(header || '')).split(',').map((x) => x.trim()).filter(Boolean);
  return all.length ? all[all.length - 1] : '';
}
