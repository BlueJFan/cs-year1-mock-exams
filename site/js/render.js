// KaTeX text rendering and allow-list SVG rebuilding.
import { el } from './dom.js';

/** Split prose on balanced unescaped dollar delimiters ($$ before $). */
export function splitMath(source) {
  const parts = [];
  let text = '';
  let i = 0;
  const flush = () => { if (text) parts.push({ type: 'text', value: text }); text = ''; };
  while (i < source.length) {
    if (source[i] === '\\' && source[i + 1] === '$') { text += '$'; i += 2; continue; }
    if (source[i] !== '$') { text += source[i++]; continue; }
    const delim = source[i + 1] === '$' ? '$$' : '$';
    let j = i + delim.length;
    while (j < source.length && !source.startsWith(delim, j)) j += source[j] === '\\' ? 2 : 1;
    if (j >= source.length) throw new Error('Unbalanced $ delimiter');
    flush();
    parts.push({ type: 'math', value: source.slice(i + delim.length, j), display: delim === '$$' });
    i = j + delim.length;
  }
  flush();
  return parts;
}

// ```fenced``` or <pre><code> blocks, and `inline` code. Nothing inside them is read as math or HTML.
const CODE = /```(?:[\w-]*\n)?([\s\S]*?)\n?```|<pre><code>\n?([\s\S]*?)\n?<\/code><\/pre>|`([^`\n]+)`/g;
// Math spans are matched first so a backtick inside $...$ stays part of the formula.
const TOKEN = new RegExp(`\\\\.|\\$\\$(?:\\\\.|[^\\\\])*?\\$\\$|\\$(?:\\\\.|[^\\\\$])*\\$|${CODE.source}`, 'g');

export function richText(source) {
  const fragment = document.createDocumentFragment();
  let from = 0;
  for (const match of source.matchAll(TOKEN)) {
    const [whole, fenced, tagged, inline] = match;
    const block = fenced ?? tagged;
    if (block === undefined && inline === undefined) continue;
    appendMath(fragment, source.slice(from, match.index));
    fragment.append(inline === undefined ? el('pre', {}, el('code', {}, block)) : el('code', {}, inline));
    from = match.index + whole.length;
  }
  appendMath(fragment, source.slice(from));
  return fragment;
}

function appendMath(fragment, source) {
  for (const part of splitMath(source)) {
    if (part.type === 'text') { fragment.append(part.value); continue; }
    const holder = el('span', { class: part.display ? 'math-display' : 'math-inline' });
    window.katex.render(part.value, holder, {
      displayMode: part.display, throwOnError: true, strict: 'error', trust: false, output: 'htmlAndMathml',
    });
    fragment.append(holder);
  }
}

/** Plain label for accessible names, e.g. "$a$" -> "a". */
export const plain = (latex) => latex.replace(/\$/g, '').replace(/\\/g, '');

const SVG_NS = 'http://www.w3.org/2000/svg';
const ELEMENTS = new Set(['svg', 'g', 'title', 'desc', 'defs', 'marker', 'path', 'line', 'circle', 'ellipse',
  'rect', 'polygon', 'polyline', 'text', 'tspan', 'clipPath', 'mask', 'pattern']);
const ATTRIBUTES = new Set(['id', 'viewBox', 'role', 'aria-labelledby', 'aria-describedby', 'aria-label', 'aria-hidden',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'dx', 'dy', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'd', 'points',
  'transform', 'preserveAspectRatio', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width',
  'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity', 'opacity',
  'font-family', 'font-size', 'font-style', 'font-weight', 'text-anchor', 'dominant-baseline',
  'refX', 'refY', 'markerWidth', 'markerHeight', 'markerUnits', 'orient',
  'marker-start', 'marker-mid', 'marker-end', 'clip-path', 'mask', 'clipPathUnits', 'maskUnits',
  'maskContentUnits', 'patternUnits', 'patternContentUnits', 'patternTransform']);
const URL_ATTRIBUTES = new Set(['fill', 'stroke', 'marker-start', 'marker-mid', 'marker-end', 'clip-path', 'mask']);

export function buildSvg(source, prefix) {
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) throw new Error('DTDs and stylesheets are not allowed');
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('SVG is not well-formed');
  const root = doc.documentElement;
  if (root.localName !== 'svg' || root.namespaceURI !== SVG_NS) throw new Error('Root element must be an SVG');
  const box = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  if (box.length !== 4 || !(box[2] > 0) || !(box[3] > 0)) throw new Error('A positive viewBox is required');

  const ids = new Set([...doc.querySelectorAll('[id]')].map((n) => n.getAttribute('id')));
  const rename = (id) => {
    if (!ids.has(id)) throw new Error(`Unresolved SVG reference: ${id}`);
    return `${prefix}-${id}`;
  };

  const copy = (node) => {
    if (node.namespaceURI !== SVG_NS || !ELEMENTS.has(node.localName)) {
      throw new Error(`SVG element not allowed: ${node.nodeName}`);
    }
    const out = document.createElementNS(SVG_NS, node.localName);
    for (const attr of node.attributes) {
      const { name } = attr;
      let { value } = attr;
      if (name === 'xmlns') continue;
      if (!ATTRIBUTES.has(name)) throw new Error(`SVG attribute not allowed: ${name}`);
      if (name === 'id') value = rename(value);
      else if (name === 'aria-labelledby' || name === 'aria-describedby') {
        value = value.trim().split(/\s+/).map(rename).join(' ');
      } else if (/url\s*\(|\\|javascript:/i.test(value)) {
        const local = URL_ATTRIBUTES.has(name) && /^url\(#([\w.-]+)\)$/.exec(value);
        if (!local) throw new Error(`Unsafe SVG value in ${name}`);
        value = `url(#${rename(local[1])})`;
      }
      out.setAttribute(name, value);
    }
    for (const child of node.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) out.append(copy(child));
      else if (child.nodeType === Node.TEXT_NODE) out.append(child.textContent);
    }
    return out;
  };

  const svg = copy(root);
  // Scale down proportionally, but keep labels at 11px or more: below that the frame scrolls.
  const sizes = [...doc.querySelectorAll('text')].map((t) => Number(t.getAttribute('font-size'))).filter((n) => n > 0);
  const minWidth = sizes.length ? (box[2] * 11) / Math.min(...sizes) : 320;
  svg.style.width = '100%';
  svg.style.height = 'auto';
  svg.style.maxWidth = `${box[2]}px`;
  svg.style.minWidth = `${Math.min(box[2], minWidth)}px`;
  return svg;
}

export const diagram = (question) => (question.diagramSvg
  ? el('div', { class: 'diagram' }, buildSvg(question.diagramSvg, question.slotId))
  : null);

/** Render every math and SVG field once so a broken paper is blocked before Start. */
export function verifyRendering(paper) {
  paper.questions.forEach((q, index) => {
    const check = (field, fn) => {
      try { fn(); } catch (error) { throw new Error(`Question ${index + 1}, ${field}: ${error.message}`); }
    };
    const text = (field, value) => check(field, () => richText(value));
    text('promptLatex', q.promptLatex);
    text('solutionLatex', q.solutionLatex);
    q.commonTraps?.forEach((t, i) => text(`commonTraps[${i}]`, t));
    Object.entries(q.optionFeedback ?? {}).forEach(([k, v]) => text(`optionFeedback.${k}`, v));
    q.options?.forEach((o) => text(`option ${o.id}`, o.labelLatex));
    q.header?.forEach((h, i) => text(`header[${i}]`, h));
    q.rows?.flat().forEach((c) => c.fixedLatex !== undefined && text('fixedLatex', c.fixedLatex));
    if (q.diagramSvg) check('diagramSvg', () => buildSvg(q.diagramSvg, q.slotId));
  });
}
