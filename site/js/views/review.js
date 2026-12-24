// Read-only Review & Solutions page. Everything comes from the attempt snapshot.
import { el, button, formatDate, formatDuration, marks, gradeSuffix, signed, pageHeading, breadcrumb } from '../dom.js';
import { richText, diagram } from '../render.js';
import { open } from '../storage.js';
import { route, attemptMaxMarks } from '../attempts.js';
import { isCorrectChoice } from '../grading.js';
import { moduleOf, moduleRoute } from '../modules.js';
import { answerTable, cellLabel } from './quiz.js';

const verdict = (good, text) => el('span', { class: good ? 'good' : 'bad' }, `${good ? '✔' : '✘'} ${text}`);
const creditOf = (score, max) => (score === max ? 'Full credit' : score > 0 ? 'Partial credit' : 'Zero credit');

function checkboxReview(q, response, result) {
  const selected = new Set(response);
  return [
    el('ul', { class: 'review-options' }, q.options.map((o) => {
      const chosen = selected.has(o.id);
      const good = chosen === o.isCorrect;
      const text = chosen
        ? (o.isCorrect ? 'Correctly selected' : 'Wrong selection')
        : (o.isCorrect ? 'Missed correct option' : 'Correctly left unchecked');
      return el('li', { class: good ? 'is-good' : 'is-bad' },
        el('label', { class: 'option' },
          el('input', { type: 'checkbox', checked: chosen, disabled: true }),
          el('span', {}, richText(o.labelLatex))),
        el('p', { class: 'facts' },
          verdict(good, text),
          ` · ${chosen ? 'Selected' : 'Not selected'} · Key: ${o.isCorrect ? 'correct' : 'incorrect'} option`,
          ` · Weight ${signed(o.weight)} · Applied ${signed(result.contributions[o.id])}`),
        el('p', { class: 'feedback' }, richText(q.optionFeedback[o.id])));
    })),
    el('p', { class: 'raw' }, `Raw sum: ${signed(result.raw)} → question mark (minimum zero): ${marks(result.score)}`),
  ];
}

function singleChoiceReview(q, response = '', result) {
  return [
    el('ul', { class: 'review-options' }, q.options.map((o) => {
      const chosen = response === o.id;
      const key = isCorrectChoice(o);
      const text = chosen ? (key ? 'Correctly selected' : 'Wrong selection') : 'Correct answer';
      return el('li', { class: chosen && !key ? 'is-bad' : key ? 'is-good' : 'is-neutral' },
        el('label', { class: 'option' },
          el('input', { type: 'radio', name: `review-${q.slotId}`, checked: chosen, disabled: true }),
          el('span', {}, richText(o.labelLatex))),
        chosen || key ? el('p', { class: 'facts' }, verdict(key, text)) : null,
        q.optionFeedback ? el('p', { class: 'feedback' }, richText(q.optionFeedback[o.id])) : null);
    })),
    el('p', { class: 'raw' }, response
      ? `Question mark: ${marks(result.score)} / ${marks(q.marks)}`
      : `Not answered. Question mark: ${marks(0)} / ${marks(q.marks)}`),
  ];
}

function numericReview(q, response = '', result) {
  return [
    el('label', {}, 'Answer: ', el('input', { type: 'text', class: 'answer', value: response, disabled: true })),
    el('p', { class: 'facts' }, verdict(result.correct, result.correct ? 'Correct' : 'Incorrect')),
    el('p', {}, 'Submitted: ', el('code', {}, response === '' ? '(blank)' : response),
      ` · Expected: ${q.correctInteger} · Points: ${marks(result.score)} / ${marks(q.marks)}`),
    el('p', { class: 'feedback' }, richText(q.optionFeedback.answer)),
  ];
}

function tableReview(q, response = {}, result) {
  const items = [];
  q.rows.forEach((row) => row.forEach((cell, column) => {
    if (cell.blankId === undefined) return;
    const blank = q.blanks.find((b) => b.id === cell.blankId);
    const earned = result.cells[blank.id];
    const entered = response[blank.id] ?? '';
    items.push(el('li', { class: earned ? 'is-good' : 'is-bad' },
      el('p', { class: 'facts' },
        verdict(earned > 0, cellLabel(q, row, column)),
        ' · Entered: ', el('code', {}, entered === '' ? '(blank)' : entered),
        ' · Accepted: ', blank.acceptedAnswers.map((a, i) => [i ? ', ' : '', el('code', {}, a)]),
        ` · ${earned} / ${blank.marks} marks`),
      el('p', { class: 'feedback' }, richText(q.optionFeedback[blank.id]))));
  }));
  return [
    answerTable(q, (blankId, label) => el('input', {
      type: 'text', class: `cell-input ${result.cells[blankId] ? 'good-box' : 'bad-box'}`,
      value: response[blankId] ?? '', disabled: true, 'aria-label': label,
    })),
    el('ul', { class: 'review-options' }, items),
  ];
}

const REVIEWERS = { checkbox: checkboxReview, numeric: numericReview, short_answer_table: tableReview, single_choice: singleChoiceReview };

function questionReview(attempt, q, number) {
  const result = attempt.breakdown[q.slotId];
  return el('section', { class: 'question', id: `q${number}`, tabindex: '-1', 'aria-label': `Question ${number}` },
    el('div', { class: 'info' },
      el('h2', {}, 'Question ', el('span', { class: 'q-number' }, String(number))),
      el('p', { class: result.score === q.marks ? 'good' : result.score ? 'partial' : 'bad' }, creditOf(result.score, q.marks)),
      el('p', {}, `Mark ${marks(result.score)} out of ${marks(q.marks)}`),
      attempt.flags.includes(q.slotId) ? el('p', {}, '⚑ Flagged') : null),
    el('div', { class: 'body' },
      el('div', { class: 'prompt' }, richText(q.promptLatex)),
      diagram(q),
      REVIEWERS[q.inputType](q, attempt.answers[q.slotId], result),
      el('div', { class: 'why' },
        el('h3', {}, 'Why?'),
        el('div', {}, richText(q.solutionLatex)),
        q.commonTraps ? [el('h3', {}, 'Common traps'),
          el('ul', {}, q.commonTraps.map((t) => el('li', {}, richText(t))))] : null)));
}

export function reviewView(app, attempt) {
  const { examId, snapshot } = attempt;
  const history = open(examId).record.submitted;
  const view = app.reviewState;
  if (view.attemptId !== attempt.attemptId) Object.assign(view, { attemptId: attempt.attemptId, paged: false, page: 1 });

  const rerender = () => app.render();
  const jump = (number) => {
    if (view.paged) {
      view.page = snapshot.pages.findIndex((p) => p.includes(number)) + 1;
      rerender();
    }
    const target = document.getElementById(`q${number}`);
    target.scrollIntoView({ block: 'start' });
    target.focus({ preventScroll: true });
  };

  const row = (label, ...value) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', {}, value));
  const maxMarks = attemptMaxMarks(attempt);
  const numbers = view.paged ? snapshot.pages[view.page - 1] : snapshot.pages.flat();

  return el('div', { class: 'quiz' },
    el('div', { class: 'quiz-head' },
      breadcrumb(snapshot.title, 'Review'), pageHeading(snapshot.title),
      el('label', { class: 'history' }, 'Attempt history: ',
        el('select', { onchange: (e) => { location.hash = route(examId, 'review', e.target.value); } },
          history.map((a, i) => el('option', {
            value: a.attemptId, selected: a.attemptId === attempt.attemptId,
          }, `Attempt ${i + 1} — ${formatDate(a.startedAt)} — ${marks(a.total)}${gradeSuffix(a.total, attemptMaxMarks(a))}`)))),
      el('table', { class: 'review-summary' }, el('tbody', {},
        row('Status', 'Finished'),
        row('Mode', attempt.mode === 'timed' ? 'Timed' : 'Untimed'),
        row('Started', formatDate(attempt.startedAt)),
        row('Completed', formatDate(attempt.completedAt)),
        row('Time taken', formatDuration(attempt.startedAt, attempt.completedAt)),
        row('Marks', el('strong', {}, marks(attempt.total)), `/${marks(maxMarks)}`),
        row('Grade', el('strong', {}, marks(attempt.total)), gradeSuffix(attempt.total, maxMarks))))),
    el('nav', { class: 'quiz-nav', 'aria-label': 'Quiz navigation' },
      el('h2', {}, 'Quiz navigation'),
      el('div', { class: 'nav-grid' }, snapshot.questions.map((q, i) => {
        const { score } = attempt.breakdown[q.slotId];
        const full = score === q.marks;
        const isFlagged = attempt.flags.includes(q.slotId);
        return button(String(i + 1), () => jump(i + 1), {
          class: `nav-q ${full ? 'full' : score ? 'part' : 'zero'}${isFlagged ? ' flagged' : ''}`,
          'aria-label': `Question ${i + 1}, ${creditOf(score, q.marks)}${isFlagged ? ', flagged' : ''}`,
        });
      })),
      el('p', { class: 'legend' }, 'Green: full credit · Amber: partial · Red: zero · ⚑ flagged'),
      button(view.paged ? 'Show all questions' : 'Show one page at a time', () => {
        view.paged = !view.paged;
        view.page = 1;
        rerender();
      }, { class: 'btn link' }),
      button('Finish review', () => { location.hash = moduleRoute(moduleOf(examId)); }, { class: 'btn link' })),
    el('div', { class: 'questions' },
      numbers.map((n) => questionReview(attempt, snapshot.questions[n - 1], n)),
      view.paged ? el('div', { class: 'actions page-actions' },
        view.page > 1 ? button('Previous page', () => { view.page -= 1; rerender(); window.scrollTo(0, 0); }) : null,
        view.page < snapshot.pages.length ? button('Next page', () => { view.page += 1; rerender(); window.scrollTo(0, 0); }) : null) : null));
}
