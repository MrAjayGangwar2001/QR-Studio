// Online codes: content that is locked on the sender's phone, kept here for a
// chosen time, and removed the moment its creator revokes it.
//
// The server only ever receives locked bytes. The key stays in the QR code.
//
// A stored file is named  c/<expiry><who><owner>
//   expiry  7 letters: end time in seconds, base 36
//   who     8 letters: changes daily, used only to count uploads per connection
//   owner  22 letters: made from a secret that stays on the creator's phone
// So no database is needed: the name says when it ends and who may remove it.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const FOLDER = 'c/';
export const MIN_BYTES = 31;
export const MAX_BYTES = 10 * 1024 * 1024 + 4096; // 10 MB of content plus the lock around it
/** 1 hour, 1 day, 7 days, 30 days, 60 days. */
export const LIFETIMES = [3600, 86400, 604800, 2592000, 5184000];
export const LONGEST = 5184000;
export const PER_PERSON_A_DAY = 10;
export const EVERYONE_A_DAY = 30;
/** New uploads stop here, below the 1 GB that the free storage plan includes. */
export const STORE_BYTES = 900 * 1000 * 1000;

const UPLOAD_MINUTES = 10;
const LIST_REUSE = 20_000;
const NAME = /^[0-9a-z]{7}[0-9a-f]{8}[A-Za-z0-9_-]{22}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

export const ownerOf = (secret) =>
  createHash('sha256').update('qrstudio-owner:' + secret).digest('base64url').slice(0, 22);

/** The end time of a stored name, in milliseconds. */
export const expiryOf = (name) => parseInt(name.slice(0, 7), 36) * 1000;

function reply(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

const fail = (status, error) => reply(status, { error });

function addressOf(request) {
  const forwarded = request.headers.get('x-forwarded-for') || '';
  return request.headers.get('x-real-ip') || forwarded.split(',')[0].trim() || 'unknown';
}

async function readJson(request) {
  try {
    const text = await request.text();
    if (text.length > 2000) return null;
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function same(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * [storage] needs: configured, list(), signUpload(pathname, size, validUntil),
 * read(pathname), remove(pathnames).
 */
export function createService({ storage, env, now = () => Date.now() }) {
  const calls = new Map(); // short bursts from one connection
  const issued = new Map(); // uploads allowed a moment ago, which may not be listed yet
  let listing = null;

  const setUp = () => storage.configured && (env.CRON_SECRET || '').length >= 16;

  function tooFast(kind, address, perMinute) {
    const time = now();
    if (calls.size > 5000) calls.clear();
    const key = kind + ' ' + address;
    const recent = (calls.get(key) || []).filter((at) => time - at < 60_000);
    recent.push(time);
    calls.set(key, recent);
    return recent.length > perMinute;
  }

  async function removeQuietly(pathnames) {
    try {
      for (let i = 0; i < pathnames.length; i += 100) await storage.remove(pathnames.slice(i, i + 100));
      return true;
    } catch (error) {
      console.error('remove failed', error);
      return false;
    }
  }

  function isOver(file, time) {
    if (!file.pathname.startsWith(FOLDER)) return false;
    const name = file.pathname.slice(FOLDER.length);
    // The age check also covers a file with an unexpected name.
    return (NAME.test(name) && expiryOf(name) <= time) || time - file.uploadedAt > (LONGEST + 86400) * 1000;
  }

  /** Reads the store's file list, removing anything whose time is over. */
  async function refresh() {
    const time = now();
    if (listing && time - listing.at <= LIST_REUSE) return;
    const files = await storage.list();
    const over = files.filter((file) => isOver(file, time));
    if (over.length) await removeQuietly(over.map((file) => file.pathname));
    listing = { at: time, files: files.filter((file) => !over.includes(file)) };
  }

  /** What is stored now, including uploads that are still on their way. */
  function stored() {
    const time = now();
    const all = new Map(listing.files.map((file) => [file.pathname, file]));
    for (const [pathname, file] of issued) {
      if (time - file.uploadedAt > UPLOAD_MINUTES * 60_000) issued.delete(pathname);
      else if (!all.has(pathname)) all.set(pathname, file);
    }
    return [...all.values()];
  }

  return {
    /** Gives permission to upload one locked file of a stated size. */
    async upload(request) {
      if ((env.UPLOADS || '').toLowerCase() === 'off') return fail(503, 'closed');
      if (!setUp()) return fail(503, 'not_set_up');
      const address = addressOf(request);
      if (tooFast('upload', address, 6)) return fail(429, 'slow_down');
      const body = await readJson(request);
      const { secret, size, lifetime } = body || {};
      if (typeof secret !== 'string' || !SECRET.test(secret) || !Number.isInteger(size) || !LIFETIMES.includes(lifetime)) {
        return fail(400, 'bad_request');
      }
      if (size > MAX_BYTES) return fail(413, 'too_large');
      if (size < MIN_BYTES) return fail(400, 'bad_request');

      try {
        await refresh();
        // No waiting from here until the new upload is counted, so that requests
        // arriving together cannot all slip past a limit.
        const files = stored();
        const time = now();
        const day = new Date(time).toISOString().slice(0, 10);
        const who = createHmac('sha256', env.CRON_SECRET).update(address + '|' + day).digest('hex').slice(0, 8);
        const today = files.filter(
          (file) => file.pathname.startsWith(FOLDER) && file.uploadedAt >= Date.parse(day + 'T00:00:00Z'),
        );
        if (today.filter((file) => file.pathname.slice(FOLDER.length + 7, FOLDER.length + 15) === who).length >= PER_PERSON_A_DAY) {
          return fail(429, 'daily_limit');
        }
        if (today.length >= EVERYONE_A_DAY) return fail(429, 'busy_today');
        if (files.reduce((sum, file) => sum + file.size, 0) + size > STORE_BYTES) return fail(507, 'full');

        const end = Math.floor(time / 1000) + lifetime;
        const code = end.toString(36).padStart(7, '0') + who + ownerOf(secret);
        const pathname = FOLDER + code;
        issued.set(pathname, { pathname, size, uploadedAt: time });
        let upload;
        try {
          upload = await storage.signUpload(pathname, size, time + UPLOAD_MINUTES * 60_000, request);
        } catch (error) {
          issued.delete(pathname);
          throw error;
        }
        return reply(200, { code, upload, expiresAt: end * 1000 });
      } catch (error) {
        console.error('upload failed', error);
        return fail(502, 'storage');
      }
    },

    /** Sends the locked bytes of a code that is still valid. */
    async open(request) {
      if (!storage.configured) return fail(503, 'not_set_up');
      const code = new URL(request.url, 'https://site.invalid').searchParams.get('code') || '';
      if (!NAME.test(code)) return fail(400, 'bad_request');
      if (tooFast('open', addressOf(request), 30)) return fail(429, 'slow_down');
      if (expiryOf(code) <= now()) {
        await removeQuietly([FOLDER + code]);
        return fail(410, 'expired');
      }
      try {
        const file = await storage.read(FOLDER + code);
        if (!file) return fail(404, 'gone');
        const headers = { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' };
        return new Response(file.stream, { status: 200, headers });
      } catch (error) {
        console.error('open failed', error);
        return fail(502, 'storage');
      }
    },

    /** Removes a code for good. Only the holder of its secret can do this. */
    async revoke(request) {
      if (!storage.configured) return fail(503, 'not_set_up');
      if (tooFast('revoke', addressOf(request), 30)) return fail(429, 'slow_down');
      const body = await readJson(request);
      const { code, secret } = body || {};
      if (typeof code !== 'string' || !NAME.test(code) || typeof secret !== 'string' || !SECRET.test(secret)) {
        return fail(400, 'bad_request');
      }
      if (!same(code.slice(15), ownerOf(secret))) return fail(403, 'not_owner');
      try {
        await storage.remove([FOLDER + code]);
      } catch (error) {
        console.error('revoke failed', error);
        return fail(502, 'storage');
      }
      issued.delete(FOLDER + code);
      if (listing) listing.files = listing.files.filter((file) => file.pathname !== FOLDER + code);
      return reply(200, { revoked: true });
    },

    /** Run daily by the host: removes everything whose time is over. */
    async cleanup(request) {
      const secret = env.CRON_SECRET || '';
      if (secret.length < 16 || !same(request.headers.get('authorization') || '', 'Bearer ' + secret)) {
        return fail(401, 'not_allowed');
      }
      if (!storage.configured) return fail(503, 'not_set_up');
      try {
        const files = await storage.list();
        const time = now();
        const over = files.filter((file) => isOver(file, time)).map((file) => file.pathname);
        if (over.length && !(await removeQuietly(over))) return fail(502, 'storage');
        listing = null;
        return reply(200, { removed: over.length, kept: files.length - over.length });
      } catch (error) {
        console.error('cleanup failed', error);
        return fail(502, 'storage');
      }
    },
  };
}
