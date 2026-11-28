// Opens codes that are locked with a PIN, on the visitor's own device.

const MARKER = '#q1.';
const ROUNDS = 300000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export const PIN_LENGTH = 4;

export function isValidPin(pin) {
  return /^[0-9]{4}$/.test(pin);
}

/** True when the address bar holds something meant for this page, even if it is cut off. */
export function looksLocked(hash) {
  return /^#q[0-9]/.test(hash);
}

/** The locked bytes from an address part such as "#q1.abc...", or null when incomplete. */
export function readLocked(hash) {
  if (!hash.startsWith(MARKER)) return null;
  const data = hash.slice(MARKER.length);
  if (data.length < 60 || data.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/.test(data)) return null;
  const text = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
  return bytes.length > SALT_BYTES + IV_BYTES + TAG_BYTES ? bytes : null;
}

/** The exact content, or null when the PIN is wrong or the code is damaged. */
export async function unlock(bytes, pin) {
  if (!isValidPin(pin)) return null;
  const subtle = globalThis.crypto.subtle;
  const material = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes.slice(0, SALT_BYTES), iterations: ROUNDS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  try {
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(SALT_BYTES, SALT_BYTES + IV_BYTES), tagLength: TAG_BYTES * 8 },
      key,
      bytes.slice(SALT_BYTES + IV_BYTES),
    );
    // ignoreBOM keeps every character exactly as the sender typed it.
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(plain);
  } catch {
    return null;
  }
}
