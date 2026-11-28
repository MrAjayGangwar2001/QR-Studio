import { readLocked, looksLocked, unlock, isValidPin, PIN_LENGTH } from './unlock.js';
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
let locked = null;

function route() {
  const hash = window.location.hash;
  const wantsUnlock = looksLocked(hash);
  const leaving = !unlockView.hidden && !wantsUnlock;
  home.hidden = wantsUnlock;
  unlockView.hidden = !wantsUnlock;
  document.body.classList.toggle('unlocking', wantsUnlock);
  document.title = wantsUnlock ? 'Unlock a code · QR Studio' : 'QR Studio · QR codes for Android';
  forget();
  if (wantsUnlock) {
    showLockScreen(hash);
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
  output.replaceChildren();
  output.hidden = true;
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
  if (busy || !locked || !isValidPin(pinInput.value)) return;
  busy = true;
  const button = $('#unlock-button');
  button.disabled = true;
  button.textContent = 'Opening…';
  const bytes = locked;
  let content = null;
  try {
    content = await unlock(bytes, pinInput.value);
  } catch {
    content = null;
  }
  busy = false;
  button.textContent = 'Unlock';
  if (bytes !== locked || unlockView.hidden) return;
  pinInput.value = '';
  if (content === null) {
    setMessage('That PIN did not work. Please try again.', true);
    lockCard.classList.remove('shake');
    void lockCard.offsetWidth;
    lockCard.classList.add('shake');
    pinInput.focus();
  } else {
    pinInput.blur();
    show(content);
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

function show(content) {
  const info = parse(content);
  const heading = el('h1', { tabindex: '-1' }, info.heading);
  output.replaceChildren(
    el('div', { class: 'card opened' },
      el('p', { class: 'badge' }, 'Unlocked · ' + info.title),
      heading,
      info.note ? el('p', { class: 'note' }, info.note) : null,
      el('div', { class: 'actions' }, ...info.actions.map((a, i) => actionButton(a, i === 0)).filter(Boolean)),
      el('dl', { class: 'details' }, ...info.details.map(detailRow)),
      // Plain text and numbers are already shown in full above.
      info.type === 'text' || info.type === 'number' ? null : el('details', { class: 'raw' },
        el('summary', {}, 'Original text'),
        el('pre', { class: 'exact' }, content),
        el('button', { class: 'mini', type: 'button', onclick: (e) => copyText(content, e.currentTarget) }, 'Copy')),
    ),
    el('div', { class: 'after' },
      el('button', { class: 'button', type: 'button', onclick: () => { forget(); pinInput.focus(); } }, 'Lock again'),
      el('a', { class: 'button ghost', href: '#top' }, 'What is QR Studio?')),
  );
  lockCard.hidden = true;
  output.hidden = false;
  heading.focus({ preventScroll: true });
  window.scrollTo(0, 0);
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
