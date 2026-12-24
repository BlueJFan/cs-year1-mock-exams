// Entry point: loads the manifest and papers, then routes by URL hash.
import { el, button } from './js/dom.js';
import { loadManifest, loadPaper, examIdOf } from './js/data.js';
import { verifyRendering } from './js/render.js';
import { MODULES, moduleOf, moduleRoute } from './js/modules.js';
import { moduleHubView, SITE_TITLE } from './js/views/modules.js';
import { open, save, problems, onStorageStateChange } from './js/storage.js';
import { hubView, startView } from './js/views/hub.js';
import { quizView, summaryView } from './js/views/quiz.js';
import { reviewView } from './js/views/review.js';
import { route, submitAttempt, isExpired, secondsLeft, formatClock } from './js/attempts.js';

const main = document.getElementById('main');
const notices = document.getElementById('notices');

const app = {
  manifests: {}, // module id -> { status: 'ok'|'error', files, rejected, error }
  papers: new Map(), // file -> { status: 'loading'|'ready'|'error', paper, error }
  reviewState: {},
  pendingFocus: null,
  quizJump: null,
  render,
  reload,
  reloadManifest,
};

async function loadOne(file) {
  app.papers.set(file, { status: 'loading' });
  try {
    const paper = await loadPaper(file);
    verifyRendering(paper);
    app.papers.set(file, { status: 'ready', paper });
  } catch (error) {
    app.papers.set(file, { status: 'error', error: error.message });
  }
}

async function reload(file) {
  await loadOne(file);
  render();
}

async function loadModule(module) {
  try {
    const manifest = await loadManifest(module);
    await Promise.all(manifest.files.map(loadOne));
    app.manifests[module.id] = { status: 'ok', ...manifest };
  } catch (error) {
    app.manifests[module.id] = { status: 'error', error: error.message, files: [], rejected: [] };
  }
  render();
}

async function reloadManifest() {
  await Promise.all(MODULES.filter((m) => m.manifest).map(loadModule));
}

/** Every published file across the modules loaded so far. */
const publishedFiles = () => Object.values(app.manifests).flatMap((m) => m.files);

/** Resolves the hash to a view. Only manifest members are reachable. */
function resolve() {
  const [, examId, view, attemptId] = location.hash.split('/');
  if (!examId) return { view: moduleHubView(), title: SITE_TITLE };
  if (examId === 'module') {
    const module = MODULES.find((m) => m.id === view);
    if (!module) return { redirect: '#/' };
    return { view: hubView(app, module), title: module.name };
  }
  const module = moduleOf(examId);
  if (!module?.manifest) return { redirect: '#/' };
  if (!app.manifests[module.id]) return null; // still loading
  const item = publishedFiles().includes(`${examId}.json`) ? app.papers.get(`${examId}.json`) : null;
  if (!item) return { redirect: moduleRoute(module) };

  const record = open(examId).record;
  const finished = record.submitted.find((a) => a.attemptId === attemptId);
  // A completed attempt is only ever shown as a review.
  if (finished) {
    if (view !== 'review') return { redirect: route(examId, 'review', attemptId) };
    return { view: reviewView(app, finished), title: `Review — ${finished.snapshot.title}` };
  }
  if (item.status !== 'ready') return { redirect: moduleRoute(module) };
  if (view === 'start') return { view: startView(app, item.paper), title: item.paper.title };

  const { draft } = record;
  if (!draft || draft.attemptId !== attemptId || (view !== 'quiz' && view !== 'summary')) {
    return { redirect: route(examId, 'start') };
  }
  if (draft.view !== view) {
    draft.view = view;
    save(examId);
  }
  const make = view === 'quiz' ? quizView : summaryView;
  return { view: make(app, draft), title: draft.snapshot.title };
}

/** Submits every timed draft whose clock has run out. Returns the exam IDs submitted. */
function submitExpired() {
  return publishedFiles().map(examIdOf).filter((examId) => {
    const { draft } = open(examId).record;
    return isExpired(draft) && submitAttempt(examId, draft.attemptId);
  });
}

function tick() {
  for (const node of document.querySelectorAll('[data-deadline]')) {
    node.textContent = formatClock(secondsLeft(node.dataset.deadline));
  }
  const expired = submitExpired();
  const [, current] = location.hash.split('/');
  // Module pages show saved status, so they refresh too; other papers' pages are left alone.
  if (!expired.length || (current && current !== 'module' && !expired.includes(current))) return;
  document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
  // resolve() redirects a finished attempt's quiz or summary route to its review.
  onRoute();
}

function render() {
  submitExpired();
  let result;
  try {
    result = resolve();
  } catch (error) {
    result = { view: el('p', { class: 'error' }, `This page could not be shown. ${error.message}`), title: 'Exam' };
  }
  if (!result) return;
  if (result.redirect) {
    history.replaceState(null, '', result.redirect);
    render();
    return;
  }
  main.replaceChildren(result.view);
  document.title = result.title;
  renderNotices();
}

function renderNotices() {
  const name = (examId) => app.papers.get(`${examId}.json`)?.paper?.title ?? examId;
  notices.replaceChildren(...problems().map(({ examId, state }) => {
    if (state === 'unsaved') {
      return el('div', { class: 'notice' }, `Not saved on this device (${name(examId)}). Your work is kept while this tab stays open. `,
        button('Retry', () => { save(examId); renderNotices(); }));
    }
    if (state === 'stale') {
      return el('div', { class: 'notice' }, `${name(examId)} was changed in another tab, so saving here is paused. `,
        button('Reload', () => location.reload()));
    }
    return el('div', { class: 'notice' }, `Saved data for ${name(examId)} could not be read and was not overwritten.`);
  }));
}

function onRoute() {
  render();
  if (app.pendingFocus && app.quizJump && location.hash.includes('/quiz/')) {
    app.quizJump(app.pendingFocus);
    app.pendingFocus = null;
    return;
  }
  window.scrollTo(0, 0);
  main.querySelector('h1')?.focus({ preventScroll: true });
}

onStorageStateChange(renderNotices);
setInterval(tick, 500);
document.addEventListener('visibilitychange', tick);
window.addEventListener('hashchange', onRoute);
window.addEventListener('pagehide', () => {
  const [, examId] = location.hash.split('/');
  if (examId && publishedFiles().includes(`${examId}.json`) && open(examIdOf(`${examId}.json`)).record.draft) save(examId);
});
// The skip link must not be treated as a route.
document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault();
  main.focus();
});

render();
reloadManifest();
