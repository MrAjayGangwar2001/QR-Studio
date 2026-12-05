// What goes inside a code made on this website. Every rule and message here is the
// same as in the app (Forms.kt), so a code made here reads exactly like one made there.
// The shared list in app/src/test/resources/form-vectors.txt checks both.

export const SECURITY_WPA = 'WPA / WPA2 / WPA3';
export const SECURITY_WEP = 'WEP';
export const SECURITY_NONE = 'No password';

/** The forms offered on the website, with the same field names as the app. */
export const TYPES = {
  LINK: {
    title: 'Link',
    fields: [{ key: 'url', label: 'Link', kind: 'url', required: true, hint: 'example.com/page' }],
  },
  TEXT: {
    title: 'Text',
    fields: [{ key: 'text', label: 'Text', kind: 'multiline', required: true }],
  },
  WIFI: {
    title: 'Wi-Fi',
    fields: [
      { key: 'ssid', label: 'Network name (SSID)', required: true },
      { key: 'security', label: 'Security', kind: 'choice', choices: [SECURITY_WPA, SECURITY_WEP, SECURITY_NONE], default: SECURITY_WPA },
      { key: 'password', label: 'Wi-Fi password', kind: 'password' },
      { key: 'hidden', label: 'Hidden network', kind: 'toggle', default: 'false' },
    ],
  },
  PHONE: {
    title: 'Phone',
    fields: [{ key: 'phone', label: 'Phone number', kind: 'phone', required: true, hint: '+91 98765 43210' }],
  },
  SMS: {
    title: 'SMS',
    fields: [
      { key: 'phone', label: 'Phone number', kind: 'phone', required: true },
      { key: 'message', label: 'Message', kind: 'multiline' },
    ],
  },
  EMAIL: {
    title: 'Email',
    fields: [
      { key: 'email', label: 'Email address', kind: 'email', required: true },
      { key: 'subject', label: 'Subject' },
      { key: 'body', label: 'Message', kind: 'multiline' },
    ],
  },
  WHATSAPP: {
    title: 'WhatsApp',
    fields: [
      { key: 'phone', label: 'WhatsApp number with country code', kind: 'phone', required: true, hint: '+91 98765 43210' },
      { key: 'message', label: 'Message', kind: 'multiline' },
    ],
  },
  CONTACT: {
    title: 'Contact',
    fields: [
      { key: 'first', label: 'First name' },
      { key: 'last', label: 'Last name' },
      { key: 'phone', label: 'Mobile', kind: 'phone' },
      { key: 'email', label: 'Email', kind: 'email' },
      { key: 'org', label: 'Company' },
      { key: 'job', label: 'Job title' },
      { key: 'website', label: 'Website', kind: 'url' },
    ],
  },
};

// Fields the app's contact form also has. They are not shown here but are built the same way.
const CONTACT_EXTRA = ['phone2', 'street', 'city', 'state', 'zip', 'country', 'note'];

/**
 * The text inside the code: { payload } or { error, field }.
 * [values] holds what was typed, by field name.
 */
export function build(type, values) {
  const spec = TYPES[type];
  if (!spec) throw new Error('unknown type ' + type);
  const all = { ...defaults(type), ...values };
  const raw = (key) => (all[key] === undefined || all[key] === null ? '' : String(all[key]));
  const get = (key) => trim(raw(key));

  for (const field of spec.fields) {
    if (!field.required) continue;
    const empty = field.kind === 'password' ? raw(field.key) === '' : get(field.key) === '';
    if (empty) return { error: field.label + ' is required', field: field.key };
  }

  switch (type) {
    case 'TEXT':
      return { payload: raw('text') };
    case 'LINK': {
      const url = normaliseUrl(get('url'));
      return url === null ? { error: 'Enter a valid link, without spaces', field: 'url' } : { payload: url };
    }
    case 'PHONE': {
      const phone = phoneNumber(get('phone'));
      return phone === null ? { error: 'Enter a valid phone number', field: 'phone' } : { payload: 'tel:' + phone };
    }
    case 'SMS': {
      const phone = phoneNumber(get('phone'));
      if (phone === null) return { error: 'Enter a valid phone number', field: 'phone' };
      return { payload: 'SMSTO:' + phone + ':' + raw('message') };
    }
    case 'EMAIL': {
      const email = get('email');
      if (!isEmail(email)) return { error: 'Enter a valid email address', field: 'email' };
      const query = [['subject', raw('subject')], ['body', raw('body')]]
        .filter(([, value]) => value !== '')
        .map(([name, value]) => name + '=' + percentEncode(value))
        .join('&');
      return { payload: 'mailto:' + email + (query ? '?' + query : '') };
    }
    case 'WHATSAPP': {
      const phone = phoneNumber(get('phone'));
      const digits = phone === null ? null : phone.replace(/^\+/, '');
      if (digits === null || digits.length < 8) {
        return { error: 'Enter the full number including country code', field: 'phone' };
      }
      const message = raw('message');
      return { payload: 'https://wa.me/' + digits + (message ? '?text=' + percentEncode(message) : '') };
    }
    case 'WIFI': {
      const ssid = raw('ssid');
      const security = get('security');
      const password = raw('password');
      if (security !== SECURITY_NONE && password === '') return { error: 'Enter the Wi-Fi password', field: 'password' };
      if (security === SECURITY_WPA && password.length < 8) {
        return { error: 'WPA passwords have at least 8 characters', field: 'password' };
      }
      const code = security === SECURITY_WEP ? 'WEP' : security === SECURITY_NONE ? 'nopass' : 'WPA';
      let payload = 'WIFI:T:' + code + ';S:' + escapeWifi(ssid) + ';';
      if (security !== SECURITY_NONE) payload += 'P:' + escapeWifi(password) + ';';
      if (get('hidden') === 'true') payload += 'H:true;';
      return { payload: payload + ';' };
    }
    case 'CONTACT':
      return buildContact(get, raw);
    default:
      throw new Error('unknown type ' + type);
  }
}

export function defaults(type) {
  const out = {};
  for (const field of TYPES[type].fields) if (field.default !== undefined) out[field.key] = field.default;
  return out;
}

function buildContact(get, raw) {
  const first = get('first');
  const last = get('last');
  const org = get('org');
  if (!first && !last && !org) return { error: 'Enter a name or a company', field: 'first' };
  for (const key of ['phone', 'phone2']) {
    if (get(key) && phoneNumber(get(key)) === null) return { error: 'Enter a valid phone number', field: key };
  }
  if (get('email') && !isEmail(get('email'))) return { error: 'Enter a valid email address', field: 'email' };
  const fullName = [first, last].filter(Boolean).join(' ') || org;
  const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
  lines.push('N:' + escapeText(last) + ';' + escapeText(first) + ';;;');
  lines.push('FN:' + escapeText(fullName));
  if (org) lines.push('ORG:' + escapeText(org));
  if (get('job')) lines.push('TITLE:' + escapeText(get('job')));
  const mobile = phoneNumber(get('phone'));
  if (mobile !== null) lines.push('TEL;TYPE=CELL:' + mobile);
  const other = phoneNumber(get('phone2'));
  if (other !== null) lines.push('TEL;TYPE=VOICE:' + other);
  if (get('email')) lines.push('EMAIL:' + get('email'));
  if (get('website')) lines.push('URL:' + (normaliseUrl(get('website')) ?? get('website')));
  const address = ['street', 'city', 'state', 'zip', 'country'].map(get);
  if (address.some(Boolean)) lines.push('ADR;TYPE=HOME:;;' + address.map(escapeText).join(';'));
  if (get('note')) lines.push('NOTE:' + escapeText(trim(raw('note'))));
  lines.push('END:VCARD');
  return { payload: lines.join('\n') };
}

export const contactExtraFields = CONTACT_EXTRA;

// ------------------------------------------------------------ the same helpers as the app

// Characters that Kotlin's isWhitespace() treats as space.
const SPACE = /[\t\n\u000B\f\r\u001C-\u001F\p{Zs}\p{Zl}\p{Zp}]/u;
const SPACE_AT_ENDS = /^[\t\n\u000B\f\r\u001C-\u001F\p{Zs}\p{Zl}\p{Zp}]+|[\t\n\u000B\f\r\u001C-\u001F\p{Zs}\p{Zl}\p{Zp}]+$/gu;

/** Kotlin's trim(): removes white space at both ends. */
export const trim = (value) => value.replace(SPACE_AT_ENDS, '');

export function normaliseUrl(input) {
  if (input === '' || SPACE.test(input)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\/.+/i.test(input);
  const url = hasScheme ? input : 'https://' + input;
  if (!hasScheme) {
    const host = input.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
    if (!host.includes('.') && host.toLowerCase() !== 'localhost') return null;
    if (host.startsWith('.') || host.endsWith('.')) return null;
  }
  return url;
}

/** Digits with an optional leading +; spaces, dashes and brackets are removed. */
export function phoneNumber(input) {
  if (input === '' || !/^\+?[0-9 \-().*#]+$/.test(input)) return null;
  const cleaned = input.replace(/[^0-9+*#]/g, '');
  const digits = cleaned.replace(/[^0-9]/g, '').length;
  return digits >= 3 && digits <= 17 ? cleaned : null;
}

export const isEmail = (value) => /^[A-Za-z0-9._%+\-']+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(value);

export function escapeWifi(value) {
  let out = '';
  for (const c of value) out += ('\\;,:"'.includes(c) ? '\\' : '') + c;
  return out;
}

export const escapeText = (value) => value
  .replaceAll('\\', '\\\\')
  .replaceAll('\r\n', '\n')
  .replaceAll('\n', '\\n')
  .replaceAll(';', '\\;')
  .replaceAll(',', '\\,');

/** Text as UTF-8 bytes, the way the app does it (a lone half of an emoji becomes "?"). */
export function utf8(value) {
  return new TextEncoder().encode(value.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '?'));
}

/** RFC 3986 percent encoding of everything except unreserved characters. */
export function percentEncode(value) {
  let out = '';
  for (const byte of utf8(value)) {
    const c = String.fromCharCode(byte);
    out += /[A-Za-z0-9\-._~]/.test(c) ? c : '%' + byte.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}
