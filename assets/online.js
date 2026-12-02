// Opens online codes on the visitor's own device. The locked file comes from the
// server; the key stays in the address after '#' and is never sent.
// The format is the one written by the app (core/Online.kt): change both together.

const MARKER = '#k1.';
const ROUNDS = 300000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/** True when the address bar holds an online code, even if it is cut off. */
export function looksOnline(hash) {
  return /^#k[0-9]/.test(hash);
}

function fromBase64Url(text) {
  const plain = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(plain, (c) => c.charCodeAt(0));
}

/** The file name and key from an address part such as "#k1.name.key", or null when incomplete. */
export function readOnline(hash) {
  if (!hash.startsWith(MARKER)) return null;
  const match = /^([0-9a-z]{7}[0-9a-f]{8}[A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(hash.slice(MARKER.length));
  if (!match) return null;
  return { code: match[1], key: fromBase64Url(match[2]) };
}

/**
 * Asks the server for the locked file. Gives { bytes } or { problem }.
 * Only the server's own words count as "withdrawn" or "expired".
 */
export async function fetchLocked(code, fetcher = (address, options) => fetch(address, options)) {
  let response;
  try {
    response = await fetcher('api/open?code=' + encodeURIComponent(code), { cache: 'no-store' });
    if (response.ok && (response.headers.get('content-type') || '').startsWith('application/octet-stream')) {
      return { bytes: new Uint8Array(await response.arrayBuffer()) };
    }
  } catch {
    return { problem: 'offline' };
  }
  let reason = '';
  try {
    reason = (await response.json()).error;
  } catch {
    reason = '';
  }
  return { problem: ['gone', 'expired', 'slow_down'].includes(reason) ? reason : 'unavailable' };
}

/** True or false for a readable locked file, null when it is damaged or too new. */
export function needsPin(bytes) {
  if (bytes.length < 2 || bytes[0] !== 1 || bytes[1] > 1) return null;
  const head = 2 + (bytes[1] ? SALT_BYTES : 0) + IV_BYTES + TAG_BYTES;
  return bytes.length > head ? bytes[1] === 1 : null;
}

async function pinKey(subtle, pin, salt, key) {
  const material = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const joined = new Uint8Array(salt.length + key.length);
  joined.set(salt);
  joined.set(key, salt.length);
  return new Uint8Array(await subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: joined, iterations: ROUNDS }, material, 256,
  ));
}

/**
 * The exact content: { kind: 'text', text } or { kind: 'picture', type, bytes }.
 * Null when the key or PIN is wrong or the file is damaged.
 */
export async function openLocked(bytes, key, pin = '') {
  const withPin = needsPin(bytes);
  if (withPin === null || (withPin && !/^[0-9]{4}$/.test(pin))) return null;
  const subtle = globalThis.crypto.subtle;
  const ivStart = 2 + (withPin ? SALT_BYTES : 0);
  const raw = withPin ? await pinKey(subtle, pin, bytes.subarray(2, ivStart), key) : key;
  let plain;
  try {
    const aes = await subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    plain = new Uint8Array(await subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.subarray(ivStart, ivStart + IV_BYTES), tagLength: TAG_BYTES * 8 },
      aes,
      bytes.subarray(ivStart + IV_BYTES),
    ));
  } catch {
    return null;
  }
  if (plain.length < 3) return null;
  const typeLength = (plain[1] << 8) | plain[2];
  const start = 3 + typeLength;
  if (start > plain.length) return null;
  if (plain[0] === 0) {
    // ignoreBOM keeps every character exactly as the sender typed it.
    return { kind: 'text', text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(plain.subarray(start)) };
  }
  if (plain[0] === 1) {
    const type = new TextDecoder().decode(plain.subarray(3, start));
    return PICTURE_TYPES.includes(type) ? { kind: 'picture', type, bytes: plain.subarray(start) } : null;
  }
  return null;
}
