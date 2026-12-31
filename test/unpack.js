// What a client makes of a message from the shard: JSON text, or packed bytes.
import { SnapDecoder } from '../shared/wire.js';

/** One per connection: packed messages build on the ones before them. */
export function unpacker() {
  const dec = new SnapDecoder();
  return (/** @type {any} */ d) => (typeof d === 'string' ? JSON.parse(d) : dec.open(d));
}
