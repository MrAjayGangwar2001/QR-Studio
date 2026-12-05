// The "Make a QR code" page. Everything happens on this device: nothing is sent anywhere.
import { build, TYPES, SECURITY_NONE } from './qr-forms.js';
import { colourWarning, draw, EYE_SHAPES, makeMatrix, MODULE_SHAPES, svg } from './qr-draw.js';
import { keepOffline, loadRelease } from './release.js';

const $ = (selector) => document.querySelector(selector);

/** Small element builder. Text is always set as text, never as HTML. */
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === false || value === null || value === undefined) continue;
    if (name === 'class') node.className = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== ''));
  return node;
}

const MODULE_NAMES = { SQUARE: 'Square', ROUNDED: 'Rounded', DOTS: 'Dots', CLASSY: 'Classy' };
const EYE_NAMES = { SQUARE: 'Square', ROUNDED: 'Rounded', CIRCLE: 'Circle' };
const SWATCHES = [
  ['Black', '#000000', '#ffffff'],
  ['Navy', '#1e3a8a', '#ffffff'],
  ['Indigo', '#4338ca', '#eef2ff'],
  ['Teal', '#0f766e', '#f0fdfa'],
  ['Forest', '#166534', '#ffffff'],
  ['Wine', '#9f1239', '#fff1f2'],
  ['Coffee', '#78350f', '#fff7ed'],
];

const state = {
  type: 'LINK',
  values: {},
  style: { module: 'SQUARE', eye: 'SQUARE', foreground: '#000000', background: '#ffffff' },
  touched: new Set(),
  matrix: null,
};

// ------------------------------------------------------------ choosing the type

function radio(value, label, checked, onPick, extra = {}) {
  return el('button', {
    type: 'button', role: 'radio', class: 'chip' + (checked ? ' on' : ''), 'aria-checked': String(checked),
    'data-value': value, onclick: () => onPick(value), ...extra,
  }, label);
}

/** Arrow keys move between the buttons of a radio group, as in a normal radio list. */
function arrowKeys(container) {
  container.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    const buttons = [...container.querySelectorAll('[role="radio"]')];
    const at = buttons.indexOf(document.activeElement);
    if (at < 0) return;
    event.preventDefault();
    const next = buttons[(at + step + buttons.length) % buttons.length];
    next.focus();
    next.click();
  });
}

function showTypes() {
  const box = $('#types');
  box.replaceChildren(...Object.entries(TYPES).map(([type, spec]) =>
    radio(type, spec.title, type === state.type, pickType, { id: 'type-' + type.toLowerCase(), tabindex: type === state.type ? '0' : '-1' })));
}

function pickType(type) {
  if (type === state.type) return;
  state.type = type;
  state.values = {};
  state.touched.clear();
  showTypes();
  showFields();
  update();
  $('#type-' + type.toLowerCase()).focus();
}

// ------------------------------------------------------------ the form

function fieldId(key) {
  return 'field-' + key;
}

function showFields() {
  const form = $('#fields');
  const spec = TYPES[state.type];
  const rows = spec.fields.map((field) => {
    const id = fieldId(field.key);
    const value = state.values[field.key] ?? field.default ?? '';
    const onInput = (event) => {
      const target = event.target;
      state.values[field.key] = target.type === 'checkbox' ? String(target.checked) : target.value;
      if (field.kind === 'choice') syncWifi();
      update();
    };
    const onBlur = () => {
      state.touched.add(field.key);
      update();
    };
    let input;
    if (field.kind === 'multiline') {
      input = el('textarea', { id, rows: '4', oninput: onInput, onblur: onBlur });
      input.value = value;
    } else if (field.kind === 'choice') {
      input = el('select', { id, onchange: onInput }, ...field.choices.map((choice) => el('option', { value: choice }, choice)));
      input.value = value;
    } else if (field.kind === 'toggle') {
      input = el('input', { id, type: 'checkbox', onchange: onInput });
      input.checked = value === 'true';
      return el('div', { class: 'field toggle', 'data-key': field.key },
        el('label', { for: id }, input, ' ', field.label));
    } else {
      const kinds = {
        url: { type: 'text', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false' },
        phone: { type: 'tel', inputmode: 'tel' },
        email: { type: 'text', inputmode: 'email', autocapitalize: 'off', spellcheck: 'false' },
        password: { type: 'password', autocapitalize: 'off', spellcheck: 'false' },
      };
      input = el('input', { id, ...(kinds[field.kind] || { type: 'text' }), placeholder: field.hint || '', oninput: onInput, onblur: onBlur });
      input.value = value;
    }
    input.setAttribute('aria-describedby', id + '-error');
    const label = el('label', { for: id }, field.label, field.required ? el('span', { class: 'needed', 'aria-hidden': 'true' }, ' *') : null);
    const extra = field.kind === 'password'
      ? el('label', { class: 'check small-check' }, el('input', {
        type: 'checkbox',
        onchange: (event) => { input.type = event.target.checked ? 'text' : 'password'; },
      }), ' Show password')
      : null;
    return el('div', { class: 'field', 'data-key': field.key }, label, input, extra,
      el('p', { class: 'field-error', id: id + '-error' }));
  });
  form.replaceChildren(...rows);
  syncWifi();
}

/** The Wi-Fi password is hidden when the network has none. */
function syncWifi() {
  if (state.type !== 'WIFI') return;
  const security = state.values.security ?? TYPES.WIFI.fields[1].default;
  const row = document.querySelector('.field[data-key="password"]');
  if (row) row.hidden = security === SECURITY_NONE;
}

function showError(key, message) {
  for (const box of document.querySelectorAll('.field-error')) box.textContent = '';
  for (const input of document.querySelectorAll('#fields [aria-invalid]')) input.removeAttribute('aria-invalid');
  if (!key) return;
  const box = document.getElementById(fieldId(key) + '-error');
  const input = document.getElementById(fieldId(key));
  if (box) box.textContent = message;
  if (input) input.setAttribute('aria-invalid', 'true');
}

// ------------------------------------------------------------ style

function showStyle() {
  $('#module-shapes').replaceChildren(...MODULE_SHAPES.map((shape) =>
    radio(shape, MODULE_NAMES[shape], state.style.module === shape, (v) => setStyle({ module: v }), { 'data-module': shape })));
  $('#module-shapes').setAttribute('role', 'radiogroup');
  $('#module-shapes').setAttribute('aria-label', 'Dot shape');
  $('#eye-shapes').replaceChildren(...EYE_SHAPES.map((shape) =>
    radio(shape, EYE_NAMES[shape], state.style.eye === shape, (v) => setStyle({ eye: v }), { 'data-eye': shape })));
  $('#eye-shapes').setAttribute('role', 'radiogroup');
  $('#eye-shapes').setAttribute('aria-label', 'Corners');
  $('#swatches').replaceChildren(...SWATCHES.map(([name, fg, bg]) => {
    const on = state.style.foreground === fg && state.style.background === bg;
    const swatch = el('button', {
      type: 'button', class: 'swatch' + (on ? ' on' : ''), 'aria-pressed': String(on), 'aria-label': name, title: name,
      'data-colour': fg, onclick: () => setStyle({ foreground: fg, background: bg }),
    }, el('span', { class: 'swatch-dot' }));
    swatch.querySelector('.swatch-dot').style.setProperty('--swatch-fg', fg);
    swatch.style.setProperty('--swatch-bg', bg);
    return swatch;
  }));
  $('#foreground').value = state.style.foreground;
  $('#background').value = state.style.background;
}

function setStyle(change) {
  Object.assign(state.style, change);
  const focused = document.activeElement && document.activeElement.closest('.chips, .swatches') ? document.activeElement : null;
  const at = focused ? [focused.parentElement.id, focused.dataset.module || focused.dataset.eye || focused.dataset.colour] : null;
  showStyle();
  if (at) {
    const again = [...document.getElementById(at[0]).children].find((b) => (b.dataset.module || b.dataset.eye || b.dataset.colour) === at[1]);
    if (again) again.focus();
  }
  update();
}

$('#foreground').addEventListener('input', (event) => setStyle({ foreground: event.target.value }));
$('#background').addEventListener('input', (event) => setStyle({ background: event.target.value }));

// ------------------------------------------------------------ the code

let pending = 0;

function update() {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(render);
}

/** True when nothing has been typed yet, so there is nothing to complain about. */
function isBlank() {
  const spec = TYPES[state.type];
  return spec.fields.every((field) => field.kind === 'choice' || field.kind === 'toggle' || !(state.values[field.key] || '').trim());
}

function render() {
  const preview = $('#preview');
  const note = $('#preview-note');
  const result = build(state.type, state.values);
  state.matrix = null;
  let message = '';
  let warn = false;
  if (result.error) {
    const blankRequired = TYPES[state.type].fields.some((f) => f.key === result.field && f.required && !(state.values[f.key] || '').trim());
    const quiet = isBlank() || (blankRequired && !state.touched.has(result.field));
    showError(quiet ? null : result.field, result.error);
    message = quiet ? '' : result.error;
    warn = !quiet;
  } else {
    showError(null);
    state.matrix = makeMatrix(result.payload, 'M');
    if (!state.matrix) {
      message = 'This is too much for one QR code. Please shorten it.';
      warn = true;
    }
  }
  if (state.matrix) {
    const canvas = el('canvas', { class: 'preview-code', role: 'img', 'aria-label': 'Your QR code' });
    draw(canvas, state.matrix, state.style, 640);
    preview.replaceChildren(canvas);
    preview.classList.add('ready');
    const advice = colourWarning(state.style.foreground, state.style.background);
    message = advice || 'Ready. Scan it with your phone to try it.';
    warn = Boolean(advice);
  } else {
    preview.replaceChildren(el('p', { class: 'preview-empty' }, 'Fill in the details to see your code.'));
    preview.classList.remove('ready');
  }
  note.textContent = message;
  note.classList.toggle('warn', warn);
  $('#save-png').disabled = !state.matrix;
  $('#save-svg').disabled = !state.matrix;
}

// ------------------------------------------------------------ saving

function fileName(extension) {
  return 'QR-code-' + TYPES[state.type].title.toLowerCase().replace(/[^a-z]+/g, '-') + '.' + extension;
}

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = el('a', { href: url, download: name });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast('Saved ' + name);
}

$('#save-png').addEventListener('click', () => {
  if (!state.matrix) return;
  const canvas = draw(document.createElement('canvas'), state.matrix, state.style, 1024);
  canvas.toBlob((blob) => { if (blob) save(blob, fileName('png')); }, 'image/png');
});

$('#save-svg').addEventListener('click', () => {
  if (!state.matrix) return;
  save(new Blob([svg(state.matrix, state.style)], { type: 'image/svg+xml' }), fileName('svg'));
});

let toastTimer = 0;
function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), 2200);
}

// ------------------------------------------------------------ start

for (const group of ['#types', '#module-shapes', '#eye-shapes']) arrowKeys($(group));
showTypes();
showFields();
showStyle();
render();
loadRelease();
keepOffline();
