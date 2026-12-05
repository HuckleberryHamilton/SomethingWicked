// @ts-check
// WebSocket transport to an authoritative shard server. Reconnects with
// backoff; the server keeps the heir "lingering" for a few seconds so a
// dropped phone connection is not a free kill or a free escape.
import { PROTOCOL } from '../../shared/protocol.js';
import { store } from '../store.js';

export class SocketTransport {
  /** @param {string} url @param {{name:string, given:string, faction:string}|null} founding */
  constructor(url, founding) {
    this.mode = 'server';
    this.url = url;
    this.founding = founding;
    /** @type {(m:any)=>void} */
    this.cb = () => {};
    this.ws = null;
    this.tries = 0;
    this.queue = [];
    this.snapInterval = 100;
    this.status = 'connecting';
    this.connect();
  }

  static token() { return store.get('token'); }

  connect() {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      this.status = 'online';
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, token: store.get('token'), found: this.founding }));
      for (const m of this.queue.splice(0)) ws.send(m);
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.t === 'welcome' && msg.token) store.set('token', msg.token);
      this.cb(msg);
    };
    ws.onclose = () => {
      this.status = 'reconnecting';
      this.cb({ t: 'net', status: 'reconnecting' });
      const wait = Math.min(8000, 400 * 2 ** this.tries++);
      setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  }

  onMessage(cb) { this.cb = cb; }

  send(msg) {
    const s = JSON.stringify(msg);
    if (this.ws && this.ws.readyState === 1) this.ws.send(s);
    else if (msg.t !== 'in') this.queue.push(s);
  }

  update() {}
  save() {}
}
