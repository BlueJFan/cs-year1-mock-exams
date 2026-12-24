// Exam hub and KEATS-style start page.
import { el, button, primaryButton, confirmDialog, formatDate, marks, gradeSuffix, pageHeading, breadcrumb } from '../dom.js';
import { examIdOf } from '../data.js';
import { open, setAsideCorrupt } from '../storage.js';
import { route, lastSubmitted, bestAttempt, attemptMaxMarks, startAttempt, discardDraft } from '../attempts.js';
import { responseStatus, totalMarksOf } from '../grading.js';

const go = (hash) => { location.hash = hash; };
const score = (attempt) => attempt ? `${marks(attempt.total)}${gradeSuffix(attempt.total, attemptMaxMarks(attempt))}` : '—';

/** Start-page rules, worded for the question types the paper actually has. */
function instructions(paper) {
  const has = (type) => paper.questions.some((q) => q.inputType === type);
  if (!has('single_choice')) {
    return 'Answer all questions. Select all correct choices and only those. Wrong selections deduct marks within that question. Each question has a minimum of zero.';
  }
  return ['Answer all questions. Choose one option for each single-choice question; there is no negative marking.',
    has('checkbox') ? 'For checkbox questions, select all correct choices and only those; wrong selections deduct marks within that question, with a minimum of zero.' : '',
  ].filter(Boolean).join(' ');
}

async function resetDraft(examId, after) {
  const ok = await confirmDialog({
    title: 'Reset attempt?',
    lines: ['This discards the in-progress answers and flags for this paper only. Finished attempts are kept.'],
    confirmLabel: 'Reset attempt',
  });
  if (ok) { discardDraft(examId); after(); }
}

const resume = (draft) => go(route(draft.examId, draft.view, draft.attemptId));

function corruptPanel(examId, rerender) {
  return el('div', { class: 'error' },
    el('p', {}, 'Saved data for this paper could not be read. It has been left untouched.'),
    button('Set it aside and start fresh', async () => {
      const ok = await confirmDialog({
        title: 'Set saved data aside?',
        lines: ['The unreadable data is kept in this browser under a separate key. This paper then starts with no history.'],
        confirmLabel: 'Set aside',
      });
      if (ok) { setAsideCorrupt(examId); rerender(); }
    }));
}

function card(file, item, app) {
  const examId = examIdOf(file);
  const number = examId.slice(-2);
  if (item.status !== 'ready') {
    return el('article', { class: 'card' },
      el('h2', {}, `Mock ${number}`),
      item.status === 'loading' ? el('p', {}, 'Loading…') : el('div', { class: 'error' },
        el('p', {}, `This paper could not be loaded. ${item.error}`),
        button('Retry', () => app.reload(file))));
  }
  const { paper } = item;
  const entry = open(examId);
  const { draft } = entry.record;
  const last = lastSubmitted(entry.record);
  const status = draft ? 'In progress' : last ? 'Finished' : 'Not started';
  const answered = draft
    ? draft.snapshot.questions.filter((q) => responseStatus(q, draft.answers[q.slotId]) === 'saved').length : 0;

  const actions = [];
  if (draft) {
    actions.push(primaryButton('Resume', () => resume(draft)),
      button('Reset Attempt', () => resetDraft(examId, () => go(route(examId, 'start')))));
  } else if (last) {
    actions.push(primaryButton('Retake', () => go(route(examId, 'start'))));
  } else {
    actions.push(primaryButton('Start', () => go(route(examId, 'start'))));
  }
  if (last) actions.push(button('Review', () => go(route(examId, 'review', last.attemptId))));

  return el('article', { class: 'card' },
    el('h2', {}, `Mock ${number}`),
    el('p', { class: 'card-title' }, paper.title),
    el('p', {}, paper.subtitle),
    el('dl', {},
      el('dt', {}, 'Status'), el('dd', {}, status),
      el('dt', {}, 'Saved progress'), el('dd', {}, draft ? `${answered} of ${draft.snapshot.questions.length} answered` : '—'),
      el('dt', {}, 'Last grade'), el('dd', {}, score(last)),
      el('dt', {}, 'Best score'), el('dd', {}, score(bestAttempt(entry.record)))),
    entry.state === 'corrupt'
      ? corruptPanel(examId, app.render)
      : el('div', { class: 'actions' }, actions));
}

export function hubView(app, module) {
  const manifest = app.manifests[module.id];
  const root = el('div', { class: 'wrap' }, breadcrumb(), pageHeading(module.name));
  const comingSoon = () => {
    root.append(el('p', {}, 'Mock papers coming soon'), el('p', {}, el('a', { href: '#/' }, '← Back to Modules')));
    return root;
  };
  if (!module.manifest) return comingSoon();
  if (!manifest) {
    root.append(el('p', {}, 'Loading…'));
    return root;
  }
  if (manifest.status === 'error') {
    root.append(el('div', { class: 'error' },
      el('p', {}, `The list of mock exams is unavailable. ${manifest.error}`),
      button('Retry', app.reloadManifest)));
    return root;
  }
  if (manifest.rejected.length) {
    root.append(el('p', { class: 'error' }, `${manifest.rejected.length} unrecognised manifest entry/entries ignored.`));
  }
  if (!manifest.files.length) return comingSoon();
  root.append(el('div', { class: 'cards' }, manifest.files.map((f) => card(f, app.papers.get(f), app))));
  return root;
}

export function startView(app, paper) {
  const { examId } = paper;
  const entry = open(examId);
  const { draft, submitted } = entry.record;
  const last = lastSubmitted(entry.record);
  const root = el('div', { class: 'wrap' },
    breadcrumb(paper.title), pageHeading(paper.title),
    el('p', {}, paper.subtitle),
    el('p', {}, `${paper.questions.length} questions · ${totalMarksOf(paper)} marks`),
    el('p', {}, 'Repeat attempts are allowed. Grading method: last attempt.'),
    el('p', { class: 'instructions' }, instructions(paper)),
    el('p', {}, el('strong', {}, 'Last grade: '), score(last)));

  if (entry.state === 'corrupt') {
    root.append(corruptPanel(examId, app.render));
  } else if (draft) {
    root.append(el('div', { class: 'actions' },
      primaryButton('Resume', () => resume(draft)),
      button('Reset Attempt', () => resetDraft(examId, app.render))));
  } else {
    let mode = 'untimed';
    const choice = (value, label) => el('label', { class: 'option' },
      el('input', { type: 'radio', name: 'mode', value, checked: value === mode, onchange: () => { mode = value; } }),
      el('span', {}, label));
    root.append(
      el('fieldset', { class: 'options' },
        el('legend', {}, 'Attempt mode'),
        choice('timed', `Timed (${paper.timeLimitMinutes} mins)`),
        choice('untimed', 'Untimed')),
      el('p', { class: 'hint' }, 'You can finish and submit early at any time.'),
      el('div', { class: 'actions' }, primaryButton('Attempt quiz now', () => {
        const created = startAttempt(paper, mode);
        if (created) resume(created);
      })));
  }

  if (submitted.length || draft) {
    const rows = submitted.map((a, i) => el('tr', {},
      el('th', { scope: 'row' }, `Attempt ${i + 1}`),
      el('td', {}, formatDate(a.startedAt)),
      el('td', {}, 'Finished'),
      el('td', {}, score(a)),
      el('td', {}, el('a', { href: route(examId, 'review', a.attemptId) }, 'Review'))));
    if (draft) {
      rows.push(el('tr', {},
        el('th', { scope: 'row' }, `Attempt ${submitted.length + 1}`),
        el('td', {}, formatDate(draft.startedAt)),
        el('td', {}, 'In progress'), el('td', {}, '—'), el('td', {}, '—')));
    }
    root.append(el('h2', {}, 'Previous attempts'), el('div', { class: 'scroll' },
      el('table', { class: 'data' },
        el('thead', {}, el('tr', {}, ['Attempt', 'Started', 'Status', 'Grade', 'Review'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, rows))));
  }
  return root;
}
