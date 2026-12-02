import { readLocked, looksLocked, unlock, isValidPin, PIN_LENGTH } from './unlock.js';
import { looksOnline, readOnline, fetchLocked, needsPin, openLocked } from './online.js';
import { parse, isSafeLink } from './content.js';

const $ = (selector) => document.querySelector(selector);

/** Small element builder. Text is always set as text, never as HTML. */
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'class') node.className = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== ''));
  return node;
}

// ------------------------------------------------------------ which view

const home = $('#home');
const unlockView = $('#unlock');
const form = $('#pin-form');
const pinInput = $('#pin');
const message = $('#pin-message');
const output = $('#result');
const lockCard = $('#lock-card');
const statusCard = $('#status-card');
let locked = null; // a PIN code from the address
let online = null; // the locked file of an online code, with its key
let attempt = 0; // answers that arrive for an earlier code are ignored
let pictureUrl = '';

function route() {
  const hash = window.location.hash;
  const isOnline = looksOnline(hash);
  const wantsUnlock = looksLocked(hash) || isOnline;
  const leaving = !unlockView.hidden && !wantsUnlock;
  home.hidden = wantsUnlock;
  unlockView.hidden = !wantsUnlock;
  document.body.classList.toggle('unlocking', wantsUnlock);
  if (isOnline) document.title = 'Open a code · QR Studio';
  else document.title = wantsUnlock ? 'Unlock a code · QR Studio' : 'QR Studio · QR codes for Android';
  forget();
  locked = null;
  online = null;
  if (wantsUnlock) {
    if (isOnline) showOnline(hash);
    else showLockScreen(hash);
    window.scrollTo(0, 0);
  } else if (leaving) {
    // Opened from the unlock view: now that the page is visible, go to the section.
    const target = hash.length > 1 ? document.getElementById(hash.slice(1)) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }
}

/** Removes opened content from the page. */
function forget() {
  attempt += 1;
  if (pictureUrl) URL.revokeObjectURL(pictureUrl);
  pictureUrl = '';
  output.replaceChildren();
  output.hidden = true;
  statusCard.hidden = true;
  lockCard.hidden = false;
  pinInput.value = '';
  setMessage('');
}

function setMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

function showLockScreen(hash) {
  let problem = '';
  try {
    locked = readLocked(hash);
  } catch {
    locked = null;
  }
  if (!window.crypto || !window.crypto.subtle) {
    problem = 'Please open this page in an up-to-date browser.';
  } else if (!locked) {
    problem = 'This link is incomplete. Please scan the code again.';
  }
  pinInput.disabled = problem !== '';
  $('#unlock-button').disabled = true;
  if (problem) setMessage(problem, true);
  else pinInput.focus();
}

// ------------------------------------------------------------ online codes

const PROBLEMS = {
  gone: ['Code withdrawn', 'The sender has withdrawn this code.'],
  expired: ['Code expired', 'This code has expired.'],
  slow_down: ['Please wait', 'Too many tries. Wait a minute and try again.', true],
  offline: ['No connection', 'Check your internet and try again.', true],
  unavailable: ['Not available just now', 'Please try again later.', true],
  damaged: ['This code could not be opened', 'Please scan it again.', true],
};

function showStatus(title, text, { busy = false, retry = false } = {}) {
  lockCard.hidden = true;
  statusCard.hidden = false;
  statusCard.classList.toggle('busy', busy);
  $('#status-title').textContent = title;
  $('#status-text').textContent = text;
  $('#status-retry').hidden = !retry;
}

function showProblem(name) {
  const [title, text, retry] = PROBLEMS[name];
  showStatus(title, text, { retry });
}

async function showOnline(hash) {
  const mine = attempt;
  let link = null;
  try {
    link = readOnline(hash);
  } catch {
    link = null;
  }
  if (!window.crypto || !window.crypto.subtle) {
    showStatus('Cannot open here', 'Please open this page in an up-to-date browser.');
    return;
  }
  if (!link) {
    showStatus('This link is incomplete', 'Please scan the code again.');
    return;
  }
  showStatus('Opening the code…', '', { busy: true });
  const answer = await fetchLocked(link.code);
  if (mine !== attempt) return;
  if (answer.problem) {
    showProblem(answer.problem);
    return;
  }
  const withPin = needsPin(answer.bytes);
  if (withPin === null) {
    showProblem('damaged');
    return;
  }
  online = { key: link.key, bytes: answer.bytes, withPin };
  if (withPin) {
    statusCard.hidden = true;
    lockCard.hidden = false;
    pinInput.disabled = false;
    $('#unlock-button').disabled = true;
    pinInput.focus();
    return;
  }
  const content = await openLocked(online.bytes, online.key).catch(() => null);
  if (mine !== attempt) return;
  if (content) showOnlineContent(content);
  else showProblem('damaged');
}

$('#status-retry').addEventListener('click', route);

// ------------------------------------------------------------ PIN entry

let busy = false;

pinInput.addEventListener('input', () => {
  pinInput.value = pinInput.value.replace(/[^0-9]/g, '').slice(0, PIN_LENGTH);
  if (pinInput.value) setMessage('');
  $('#unlock-button').disabled = !isValidPin(pinInput.value);
  if (isValidPin(pinInput.value)) form.requestSubmit();
});

$('#show-pin').addEventListener('change', (event) => {
  pinInput.type = event.target.checked ? 'text' : 'password';
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const target = online || locked;
  if (busy || !target || !isValidPin(pinInput.value)) return;
  busy = true;
  const button = $('#unlock-button');
  button.disabled = true;
  button.textContent = 'Opening…';
  const mine = attempt;
  let content = null;
  try {
    content = target === online
      ? await openLocked(target.bytes, target.key, pinInput.value)
      : await unlock(target, pinInput.value);
  } catch {
    content = null;
  }
  busy = false;
  button.textContent = 'Unlock';
  if (mine !== attempt || unlockView.hidden) return;
  pinInput.value = '';
  if (content === null) {
    setMessage('That PIN did not work. Please try again.', true);
    lockCard.classList.remove('shake');
    void lockCard.offsetWidth;
    lockCard.classList.add('shake');
    pinInput.focus();
  } else {
    pinInput.blur();
    if (target === online) showOnlineContent(content);
    else show(content);
  }
});

// ------------------------------------------------------------ opened content

async function copyText(value, button) {
  let done = false;
  try {
    await navigator.clipboard.writeText(value);
    done = true;
  } catch {
    const area = el('textarea', { class: 'offscreen', readonly: '' });
    area.value = value;
    document.body.append(area);
    area.select();
    done = document.execCommand('copy');
    area.remove();
  }
  toast(done ? 'Copied' : 'Could not copy. Select the text and copy it.');
  if (button) button.focus();
}

let toastTimer = 0;
function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), 2200);
}

function saveFile(action) {
  const url = URL.createObjectURL(new Blob([action.body], { type: action.mime + ';charset=utf-8' }));
  const anchor = el('a', { href: url, download: action.filename });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function actionButton(action, primary) {
  const style = primary ? 'button primary' : 'button';
  if (action.kind === 'link') {
    if (!isSafeLink(action.href)) return null;
    const web = /^https?:/i.test(action.href);
    const attributes = { class: style, href: action.href, rel: 'noopener noreferrer' };
    if (web) attributes.target = '_blank';
    return el('a', attributes, action.label);
  }
  const run = action.kind === 'file'
    ? () => saveFile(action)
    : (event) => copyText(action.value, event.currentTarget);
  return el('button', { class: style, type: 'button', onclick: run }, action.label);
}

function detailRow(detail) {
  const hidden = '••••••••';
  const value = el('dd', { class: 'value' }, detail.secret ? hidden : detail.value);
  const buttons = el('div', { class: 'row-buttons' });
  if (detail.secret) {
    const toggle = el('button', { class: 'mini', type: 'button', 'aria-pressed': 'false' }, 'Show');
    toggle.addEventListener('click', () => {
      const showing = toggle.getAttribute('aria-pressed') === 'true';
      value.textContent = showing ? hidden : detail.value;
      toggle.textContent = showing ? 'Show' : 'Hide';
      toggle.setAttribute('aria-pressed', String(!showing));
    });
    buttons.append(toggle);
  }
  buttons.append(el('button', {
    class: 'mini', type: 'button', 'aria-label': 'Copy ' + detail.label,
    onclick: (event) => copyText(detail.value, event.currentTarget),
  }, 'Copy'));
  return el('div', { class: 'detail' }, el('div', { class: 'detail-text' }, el('dt', {}, detail.label), value), buttons);
}

function showOnlineContent(content) {
  if (content.kind === 'text') show(content.text, 'Online code');
  else showPicture(content);
}

/** Buttons under opened content. */
function afterButtons() {
  let again = null;
  if (!online) again = () => { forget(); pinInput.focus(); };
  // An online code is asked for again, so a withdrawn one stays closed.
  else if (online.withPin) again = route;
  return el('div', { class: 'after' },
    again ? el('button', { class: 'button', type: 'button', onclick: again }, 'Lock again') : null,
    el('a', { class: 'button ghost', href: '#top' }, 'What is QR Studio?'));
}

function reveal(card, heading) {
  output.replaceChildren(card, afterButtons());
  lockCard.hidden = true;
  statusCard.hidden = true;
  output.hidden = false;
  heading.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function showPicture(picture) {
  pictureUrl = URL.createObjectURL(new Blob([picture.bytes], { type: picture.type }));
  const extension = picture.type === 'image/jpeg' ? 'jpg' : picture.type.split('/')[1];
  const heading = el('h1', { tabindex: '-1' }, 'Photo');
  reveal(el('div', { class: 'card opened' },
    el('p', { class: 'badge' }, 'Online code · Photo'),
    heading,
    el('img', { class: 'received', src: pictureUrl, alt: 'Received photo' }),
    el('div', { class: 'actions' },
      el('a', { class: 'button primary', href: pictureUrl, download: 'QR-Studio-photo.' + extension }, 'Save photo')),
  ), heading);
}

function show(content, source = 'Unlocked') {
  const info = parse(content);
  const heading = el('h1', { tabindex: '-1' }, info.heading);
  reveal(
    el('div', { class: 'card opened' },
      el('p', { class: 'badge' }, source + ' · ' + info.title),
      heading,
      info.note ? el('p', { class: 'note' }, info.note) : null,
      el('div', { class: 'actions' }, ...info.actions.map((a, i) => actionButton(a, i === 0)).filter(Boolean)),
      el('dl', { class: 'details' }, ...info.details.map(detailRow)),
      // Plain text and numbers are already shown in full above.
      info.type === 'text' || info.type === 'number' ? null : el('details', { class: 'raw' },
        el('summary', {}, 'Original text'),
        el('pre', { class: 'exact' }, content),
        el('button', { class: 'mini', type: 'button', onclick: (e) => copyText(content, e.currentTarget) }, 'Copy')),
    ), heading);
}

// ------------------------------------------------------------ download details

async function loadRelease() {
  try {
    const response = await fetch('release.json', { cache: 'no-cache' });
    if (!response.ok) return;
    const release = await response.json();
    if (!/^download\/[A-Za-z0-9._-]+\.apk$/.test(release.file)) return;
    const size = (release.bytes / 1000000).toFixed(1) + ' MB';
    for (const link of document.querySelectorAll('[data-download]')) {
      link.setAttribute('href', release.file);
      link.setAttribute('download', release.file.split('/').pop());
    }
    for (const node of document.querySelectorAll('[data-version]')) node.textContent = release.version;
    for (const node of document.querySelectorAll('[data-size]')) node.textContent = size;
  } catch {
    // The page keeps the details written into it.
  }
}

// ------------------------------------------------------------ start

window.addEventListener('hashchange', route);
// Coming back with the browser's back button must not show old content.
window.addEventListener('pageshow', (event) => { if (event.persisted) route(); });
route();
loadRelease();

if ('serviceWorker' in navigator) {
  // Lets the page open again without internet after the first visit.
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
