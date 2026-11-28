// Reads the content of a code and returns plain data to be shown.

const ADDRESS_HEADER = 'Address:';
const LOGIN_HEADER = 'Login details';

/** Only these may ever become a clickable link. */
const SAFE_LINK = /^(https?|tel|sms|mailto|upi):/i;

export function isSafeLink(href) {
  return SAFE_LINK.test(href);
}

export function parse(raw) {
  const lower = raw.trimStart().slice(0, 20).toLowerCase();
  const text = raw.trim();
  try {
    if (lower.startsWith('wifi:')) return wifi(raw, text);
    if (lower.startsWith('begin:vcard')) return vcard(raw, text);
    if (lower.startsWith('mecard:')) return mecard(raw, text);
    if (lower.startsWith('begin:vcalendar') || lower.startsWith('begin:vevent')) return calendar(raw, text);
    if (lower.startsWith('tel:')) return phone(text.slice(4));
    if (lower.startsWith('smsto:') || lower.startsWith('sms:')) return sms(raw, text);
    if (lower.startsWith('mailto:')) return mailto(text);
    if (lower.startsWith('matmsg:')) return matmsg(text);
    if (lower.startsWith('geo:')) return geo(raw, text);
    if (lower.startsWith('upi://pay')) return upi(raw, text);
    if (raw.startsWith(ADDRESS_HEADER + '\n')) return address(raw.slice(raw.indexOf('\n') + 1));
    if (raw.startsWith(LOGIN_HEADER + '\n')) return login(raw);
    if (lower.startsWith('http://') || lower.startsWith('https://')) return link(raw, text);
    if (lower.startsWith('www.') && !/\s/.test(text)) return link(raw, 'https://' + text);
    if (/^\+?[0-9][0-9 -]{0,60}$/.test(text)) return number(raw);
    return plain(raw);
  } catch {
    // A badly formed code must still show its content.
    return plain(raw);
  }
}

// ------------------------------------------------------------ building blocks

function result(type, title, heading, details, actions = [], note = '') {
  return {
    type,
    title,
    heading: heading || title,
    details: details.filter((d) => d.value !== ''),
    actions: actions.filter(Boolean),
    note,
  };
}

const row = (label, value, secret = false) => ({ label, value: value || '', secret });
const open = (label, href) => (isSafeLink(href) ? { kind: 'link', label, href } : null);
const copy = (label, value) => (value ? { kind: 'copy', label, value } : null);
const file = (label, filename, mime, body) => ({ kind: 'file', label, filename, mime, body });
const enc = encodeURIComponent;
const mapLink = (query) => 'https://www.google.com/maps/search/?api=1&query=' + enc(query);

// ------------------------------------------------------------ text helpers

/** Splits at the separator but not where it is escaped with a backslash. Escapes are kept. */
export function splitEscaped(value, separator) {
  const parts = [];
  let current = '';
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '\\' && i + 1 < value.length) {
      current += c + value[i + 1];
      i++;
    } else if (c === separator) {
      parts.push(current);
      current = '';
    } else {
      current += c;
    }
  }
  parts.push(current);
  return parts;
}

export function unescapeText(value) {
  return value.replace(/\\([\s\S])/g, (_, next) => (next === 'n' || next === 'N' ? '\n' : next));
}

/** Like decodeURIComponent, but a stray % never makes it fail. */
export function percentDecode(value) {
  return value.replace(/(%[0-9a-fA-F]{2})+/g, (run) => {
    const bytes = Uint8Array.from(run.match(/[0-9a-fA-F]{2}/g), (h) => parseInt(h, 16));
    return new TextDecoder().decode(bytes);
  });
}

function query(value) {
  const map = {};
  for (const part of value.split('&')) {
    const at = part.indexOf('=');
    if (at >= 0) map[part.slice(0, at).toLowerCase()] = percentDecode(part.slice(at + 1));
  }
  return map;
}

const after = (text, mark) => (text.includes(mark) ? text.slice(text.indexOf(mark) + mark.length) : '');
const before = (text, mark) => (text.includes(mark) ? text.slice(0, text.indexOf(mark)) : text);

/** "KEY:value;KEY:value;;" as used by Wi-Fi, MECARD and MATMSG codes. */
function keyValues(body) {
  return splitEscaped(body, ';')
    .filter((p) => p.includes(':'))
    .map((p) => [before(p, ':').toUpperCase(), unescapeText(after(p, ':'))]);
}

// ------------------------------------------------------------ formats

function plain(raw) {
  const first = raw.trim().split('\n')[0].slice(0, 60);
  return result('text', 'Text', first, [row('Text', raw)], [copy('Copy text', raw)]);
}

function number(raw) {
  return result('number', 'Number', raw, [row('Number', raw)], [copy('Copy number', raw)]);
}

function link(raw, url) {
  if (/\s/.test(url)) return plain(raw);
  const whatsapp = url.match(/^https?:\/\/wa\.me\/([0-9]{6,17})(?:\?text=([^&#]*))?$/i);
  if (whatsapp) {
    const to = '+' + whatsapp[1];
    return result('whatsapp', 'WhatsApp', to,
      [row('WhatsApp', to), row('Message', percentDecode(whatsapp[2] || ''))],
      [open('Open WhatsApp chat', url), copy('Copy number', to)]);
  }
  const rest = after(url, '://');
  const authority = rest.split(/[/?#]/)[0];
  let note = 'Check the address before opening it. Only open codes from people you trust.';
  if (/^http:/i.test(url)) note = 'This link is not encrypted (http). Do not type passwords on that page.';
  if (authority.includes('@') || authority.includes('xn--') || /[^\x00-\x7f]/.test(authority)) {
    note = 'This address is disguised or uses unusual letters. Open it only if you trust the sender.';
  }
  return result('link', 'Link', authority, [row('Link', url), row('Website', authority)],
    [open('Open link', url), copy('Copy link', url)], note);
}

function phone(value) {
  return result('phone', 'Phone', value, [row('Phone', value)],
    [open('Call', 'tel:' + enc(value).replace(/%2B/g, '+')), copy('Copy number', value)]);
}

function sms(raw, text) {
  const body = after(text, ':');
  let to;
  let message;
  if (/^sms:/i.test(text) && body.includes('?')) {
    to = before(body, '?');
    message = query(after(body, '?')).body || '';
  } else {
    to = before(body, ':');
    message = body.includes(':') ? after(after(raw, ':'), ':') : '';
  }
  return result('sms', 'SMS', 'SMS to ' + to, [row('To', to), row('Message', message)], [
    open('Write SMS', 'sms:' + enc(to).replace(/%2B/g, '+') + (message ? '?&body=' + enc(message) : '')),
    copy('Copy message', message),
  ]);
}

function email(to, subject, body) {
  const params = [];
  if (subject) params.push('subject=' + enc(subject));
  if (body) params.push('body=' + enc(body));
  const href = 'mailto:' + enc(to).replace(/%40/g, '@') + (params.length ? '?' + params.join('&') : '');
  return result('email', 'Email', to, [row('To', to), row('Subject', subject), row('Message', body)],
    [open('Write email', href), copy('Copy address', to)]);
}

function mailto(text) {
  const body = text.slice(7);
  const values = query(after(body, '?'));
  return email(percentDecode(before(body, '?')), values.subject || '', values.body || '');
}

function matmsg(text) {
  const values = Object.fromEntries(keyValues(text.slice(7)));
  return email(values.TO || '', values.SUB || '', values.BODY || '');
}

function wifi(raw, text) {
  const values = Object.fromEntries(keyValues(text.slice(5)));
  if (values.S === undefined) return plain(raw);
  const password = values.P || '';
  const security = !values.T || values.T.toLowerCase() === 'nopass' ? 'None' : values.T;
  const hidden = (values.H || '').toLowerCase() === 'true';
  return result('wifi', 'Wi-Fi', values.S,
    [row('Network', values.S), row('Password', password, true), row('Security', security),
      row('Hidden network', hidden ? 'Yes' : '')],
    [copy('Copy password', password), copy('Copy network name', values.S)],
    'Copy the password, then choose this network in your phone’s Wi-Fi settings.');
}

/** vCard / calendar lines as [NAME, value], folded lines joined and parameters dropped. */
function properties(text) {
  const lines = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^[ \t]/.test(line) && lines.length) lines[lines.length - 1] += line.slice(1);
    else lines.push(line);
  }
  return lines.filter((l) => l.includes(':')).map((l) => {
    const name = before(before(l, ':'), ';').split('.').pop().toUpperCase();
    return [name, after(l, ':')];
  });
}

const crlf = (text) => text.replace(/\r\n?/g, '\n').split('\n').join('\r\n') + '\r\n';
const safeName = (name, extension) =>
  (name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 40) || 'qr-studio') + '.' + extension;

function contact(c, card) {
  const actions = [file('Save contact', safeName(c.name || 'contact', 'vcf'), 'text/vcard', crlf(card))];
  if (c.phones[0]) actions.push(open('Call', 'tel:' + enc(c.phones[0]).replace(/%2B/g, '+')));
  if (c.emails[0]) actions.push(open('Email', 'mailto:' + enc(c.emails[0]).replace(/%40/g, '@')));
  if (/^https?:\/\//i.test(c.website)) actions.push(open('Open website', c.website));
  return result('contact', 'Contact', c.name || c.organisation || 'Contact', [
    row('Name', c.name),
    ...c.phones.map((p) => row('Phone', p)),
    ...c.emails.map((e) => row('Email', e)),
    row('Company', c.organisation), row('Job title', c.jobTitle), row('Website', c.website),
    row('Address', c.address), row('Note', c.note),
  ], actions);
}

function vcard(raw, text) {
  const all = properties(text);
  const every = (name) => all.filter((p) => p[0] === name).map((p) => p[1]).filter((v) => v.trim() !== '');
  const first = (name) => (every(name).length ? unescapeText(every(name)[0]) : '');
  const joined = (value, separator) =>
    splitEscaped(value, ';').map((v) => unescapeText(v).trim()).filter(Boolean).join(separator);
  let name = first('FN');
  if (!name && every('N').length) {
    const parts = splitEscaped(every('N')[0], ';').map(unescapeText);
    name = [parts[1], parts[0]].filter(Boolean).join(' ');
  }
  return contact({
    name,
    phones: every('TEL').map(unescapeText),
    emails: every('EMAIL').map(unescapeText),
    organisation: every('ORG').length ? joined(every('ORG')[0], ', ') : '',
    jobTitle: first('TITLE'),
    website: first('URL'),
    address: every('ADR').length ? joined(every('ADR')[0], ', ') : '',
    note: first('NOTE'),
  }, text);
}

function mecard(raw, text) {
  const values = keyValues(text.slice(7));
  const every = (name) => values.filter((p) => p[0] === name).map((p) => p[1]).filter((v) => v.trim() !== '');
  const one = (name) => every(name)[0] || '';
  const c = {
    name: one('N').split(',').map((v) => v.trim()).reverse().filter(Boolean).join(' '),
    phones: every('TEL'), emails: every('EMAIL'), organisation: one('ORG'), jobTitle: '',
    website: one('URL'), address: one('ADR'), note: one('NOTE'),
  };
  const safe = (v) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([;,])/g, '\\$1');
  const card = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + safe(c.name),
    ...c.phones.map((p) => 'TEL:' + safe(p)), ...c.emails.map((e) => 'EMAIL:' + safe(e)),
    c.organisation && 'ORG:' + safe(c.organisation), c.website && 'URL:' + safe(c.website),
    c.address && 'ADR:;;' + safe(c.address) + ';;;;', c.note && 'NOTE:' + safe(c.note), 'END:VCARD']
    .filter(Boolean).join('\n');
  return contact(c, card);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function readableDate(value, utc) {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2})?Z?$/);
  if (!m || !MONTHS[m[2] - 1]) return '';
  const hour = Number(m[4] || 0);
  const clock = String(hour % 12 || 12).padStart(2, '0') + ':' + (m[5] || '00') + (hour < 12 ? ' AM' : ' PM');
  return `${m[3]} ${MONTHS[m[2] - 1]} ${m[1]}, ${clock}${utc ? ' (UTC)' : ''}`;
}

function calendar(raw, text) {
  let all = properties(text);
  const begin = all.findIndex((p) => p[0] === 'BEGIN' && p[1].trim().toUpperCase() === 'VEVENT');
  if (begin >= 0) all = all.slice(begin);
  const first = (name) => (all.find((p) => p[0] === name) || [name, ''])[1].trim();
  const title = unescapeText(first('SUMMARY'));
  const start = first('DTSTART');
  const utc = start.endsWith('Z');
  let body = text.replace(/\r\n?/g, '\n');
  // Some calendar apps want an identifier and a time stamp.
  if (!/\nUID[:;]/i.test(body)) {
    const stamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
    body = body.replace(/BEGIN:VEVENT/i,
      `BEGIN:VEVENT\nUID:${Date.now()}@qr-studio\nDTSTAMP:${stamp}`);
  }
  if (!/^BEGIN:VCALENDAR/i.test(body)) body = `BEGIN:VCALENDAR\nVERSION:2.0\n${body}\nEND:VCALENDAR`;
  return result('event', 'Event', title || 'Event', [
    row('Event', title),
    row('Starts', readableDate(start, utc)),
    row('Ends', readableDate(first('DTEND'), utc)),
    row('Place', unescapeText(first('LOCATION'))),
    row('Details', unescapeText(first('DESCRIPTION'))),
  ], [file('Add to calendar', safeName(title || 'event', 'ics'), 'text/calendar', crlf(body))]);
}

function geo(raw, text) {
  const body = text.slice(4);
  const [latitude = '', longitude = ''] = before(before(body, '?'), ';').split(',').map((v) => v.trim());
  const isNumber = (v) => v !== '' && Number.isFinite(Number(v));
  if (!isNumber(latitude) || !isNumber(longitude)) return plain(raw);
  const q = query(after(body, '?')).q || '';
  let label = q;
  if (q.includes('(') && q.endsWith(')')) label = after(q, '(').slice(0, -1);
  else if (/^-?[0-9.]+,-?[0-9.]+$/.test(q)) label = '';
  const point = `${latitude},${longitude}`;
  return result('location', 'Location', label || `${latitude}, ${longitude}`,
    [row('Place', label), row('Latitude', latitude), row('Longitude', longitude)],
    [open('Show on map', mapLink(point)), copy('Copy coordinates', point)]);
}

function address(value) {
  const place = before(value, '\nPhone: ').replace(/\n/g, ' ');
  return result('address', 'Address', value.split('\n')[0], [row('Address', value)],
    [open('Show on map', mapLink(place)), copy('Copy address', value)]);
}

function upi(raw, text) {
  const values = query(after(text, '?'));
  if (values.pa === undefined) return link(raw, text);
  return result('upi', 'UPI payment', values.pn || values.pa, [
    row('Pay to', values.pn || ''), row('UPI ID', values.pa),
    row('Amount', values.am ? '₹' + values.am : ''), row('Note', values.tn || ''),
  ], [open('Pay with a UPI app', text), copy('Copy UPI ID', values.pa)],
  'Check the name and amount inside your payment app before you pay. You never need a PIN to receive money.');
}

function login(raw) {
  const values = {};
  for (const line of after(raw, '\n').split('\n')) {
    if (line.includes(': ')) values[before(line, ': ')] = after(line, ': ');
  }
  if (values.Password === undefined) return plain(raw);
  const service = values['Website or app'] || values.Service || '';
  const username = values.Username || '';
  return result('login', 'Password', service || username || 'Password', [
    row('Website or app', service), row('Username', username),
    row('Password', values.Password, true), row('Note', values.Note || ''),
  ], [copy('Copy password', values.Password), copy('Copy username', username)]);
}
