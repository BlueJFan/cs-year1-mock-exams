// Tiny DOM helpers. All text goes in as text nodes, never as HTML.
import { MODULES, moduleOf, moduleRoute } from './modules.js';

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (name === 'class') node.className = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'value' || name === 'checked') node[name] = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export const button = (label, onclick, attrs = {}) =>
  el('button', { type: 'button', class: 'btn', onclick, ...attrs }, label);

export const primaryButton = (label, onclick, attrs = {}) =>
  button(label, onclick, { class: 'btn btn-primary', ...attrs });

/** Modal confirmation. Escape and Cancel both resolve false and restore focus. */
export function confirmDialog({ title, lines, confirmLabel }) {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    let confirmed = false;
    const ok = primaryButton(confirmLabel, () => {
      ok.disabled = true;
      confirmed = true;
      dialog.close();
    });
    const cancel = button('Cancel', () => dialog.close(), { autofocus: true });
    const dialog = el('dialog', { 'aria-labelledby': 'dialog-title' },
      el('h2', { id: 'dialog-title' }, title),
      lines.map((line) => el('p', {}, line)),
      el('div', { class: 'actions' }, cancel, ok));
    // Keep Tab inside the dialog.
    dialog.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      event.preventDefault();
      (document.activeElement === cancel ? ok : cancel).focus();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (!confirmed && opener?.isConnected) opener.focus();
      resolve(confirmed);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  hour: 'numeric', minute: '2-digit', hour12: true,
});
export const formatDate = (iso) => dateFormat.format(new Date(iso));

export function formatDuration(startIso, endIso) {
  let seconds = Math.max(0, Math.round((new Date(endIso) - new Date(startIso)) / 1000));
  const parts = [];
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['min', 60], ['sec', 1]]) {
    const n = Math.floor(seconds / size);
    seconds -= n * size;
    if (n) parts.push(`${n} ${unit}${n === 1 ? '' : 's'}`);
  }
  return parts.slice(0, 2).join(' ') || '0 secs';
}

export const marks = (n) => n.toFixed(2);

const percentageFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });
export const formatGrade = (score, maxMarks) => {
  const percentage = maxMarks === 0 ? 0 : (score / maxMarks) * 100;
  return `${percentage.toFixed(2)} out of 100.00 (${percentageFormat.format(percentage)}%)`;
};

export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

export const pageHeading = (text) => el('h1', { tabindex: '-1', class: 'quiz-title' },
  el('span', { class: 'quiz-icon', 'aria-hidden': 'true' }, '☑'), text);

/** Modules / <module> / ...items. The module is read from the current route. */
export function breadcrumb(...items) {
  const [, first, id] = location.hash.split('/');
  const onModulePage = first === 'module';
  const module = onModulePage ? MODULES.find((m) => m.id === id) : moduleOf(first ?? '');
  const moduleCrumb = onModulePage
    ? el('span', {}, module.name)
    : el('a', { href: moduleRoute(module) }, module.name);
  return el('nav', { class: 'breadcrumb', 'aria-label': 'Breadcrumb' },
    el('a', { href: '#/' }, 'Modules'), ' / ', moduleCrumb,
    items.flatMap((item) => [' / ', el('span', {}, item)]));
}
