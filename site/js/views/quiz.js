// Active quiz pages and the Summary of attempt.
import { el, button, primaryButton, confirmDialog, marks, pageHeading, breadcrumb } from '../dom.js';
import { richText, diagram, plain } from '../render.js';
import { open, save } from '../storage.js';
import { route, submitAttempt, secondsLeft, formatClock } from '../attempts.js';
import { responseStatus, emptyResponse, STATUS_LABEL } from '../grading.js';

const statusOf = (draft, q) => responseStatus(q, draft.answers[q.slotId]);
const flagged = (draft, q) => draft.flags.includes(q.slotId);

function whitespaceRule({ caseSensitive, whitespace }) {
  const space = {
    trim: 'leading and trailing spaces are ignored',
    collapse: 'leading and trailing spaces are ignored and repeated spaces count as one',
    remove: 'all spaces are ignored',
  }[whitespace];
  return `Answers are ${caseSensitive ? '' : 'not '}case-sensitive; ${space}.`;
}

/** Builds the response controls. `update` is called with each new response value. */
function controls(q, response, update) {
  if (q.inputType === 'checkbox') {
    const selected = new Set(response);
    return el('fieldset', { class: 'options' },
      el('legend', { class: 'sr-only' }, 'Select all that apply'),
      q.options.map((option) => el('label', { class: 'option' },
        el('input', {
          type: 'checkbox',
          checked: selected.has(option.id),
          onchange: (event) => {
            if (event.target.checked) selected.add(option.id); else selected.delete(option.id);
            update(q.options.filter((o) => selected.has(o.id)).map((o) => o.id));
          },
        }),
        el('span', {}, richText(option.labelLatex)))));
  }
  if (q.inputType === 'single_choice') {
    const radios = q.options.map((option) => el('input', {
      type: 'radio', name: q.slotId, value: option.id, checked: response === option.id,
      onchange: () => { clear.hidden = false; update(option.id); },
    }));
    const clear = button('Clear my choice', () => {
      radios.forEach((radio) => { radio.checked = false; });
      clear.hidden = true;
      update('');
      radios[0].focus();
    }, { class: 'btn link clear-choice' });
    clear.hidden = !response;
    return el('fieldset', { class: 'options' },
      el('legend', { class: 'sr-only' }, 'Select one'),
      q.options.map((option, i) => el('label', { class: 'option' }, radios[i], el('span', {}, richText(option.labelLatex)))),
      clear);
  }
  if (q.inputType === 'numeric') {
    const hintId = `${q.slotId}-hint`;
    return el('div', { class: 'numeric' },
      el('p', { class: 'hint', id: hintId },
        q.formatHint ? `${q.formatHint} ` : '',
        'Accepted: digits with an optional + or − sign. Surrounding spaces are ignored; no decimals, separators or units.'),
      el('label', {}, 'Answer: ', el('input', {
        type: 'text', class: 'answer', value: response, autocomplete: 'off', spellcheck: 'false',
        'aria-describedby': hintId, oninput: (event) => update(event.target.value),
      })));
  }
  const values = { ...response };
  return el('div', {},
    el('p', { class: 'hint' }, whitespaceRule(q.normalization)),
    answerTable(q, (blankId, label) => el('input', {
      type: 'text', class: 'cell-input', value: values[blankId] ?? '', autocomplete: 'off',
      autocapitalize: 'off', spellcheck: 'false', 'aria-label': label,
      oninput: (event) => { values[blankId] = event.target.value; update({ ...values }); },
    })));
}

/** Shared table layout; `blank(blankId, accessibleLabel)` supplies the editable cell. */
export function answerTable(q, blank) {
  return el('div', { class: 'scroll' }, el('table', { class: 'data answer-table' },
    el('thead', {}, el('tr', {}, q.header.map((h) => el('th', { scope: 'col' }, richText(h))))),
    el('tbody', {}, q.rows.map((row) => el('tr', {}, row.map((cell, column) => {
      if (cell.fixedLatex !== undefined) {
        return el(column === 0 ? 'th' : 'td', column === 0 ? { scope: 'row' } : {}, richText(cell.fixedLatex));
      }
      return el('td', {}, blank(cell.blankId, cellLabel(q, row, column)));
    }))))));
}

export function cellLabel(q, row, column) {
  const rowName = row[0].fixedLatex !== undefined ? plain(row[0].fixedLatex) : String(q.rows.indexOf(row) + 1);
  return `Row ${rowName}, column ${plain(q.header[column])}`;
}

/** KEATS-style countdown; app.js refreshes every [data-deadline] node. */
const timerBox = (draft) => (draft.mode === 'timed'
  ? el('p', { class: 'timer', role: 'timer' }, 'Time left: ',
    el('span', { 'data-deadline': draft.deadline }, formatClock(secondsLeft(draft.deadline))))
  : null);

function navPanel(draft, onJump, onFinish) {
  const buttons = draft.snapshot.questions.map((q, i) => button(String(i + 1), () => onJump(i + 1), { class: 'nav-q' }));
  const refresh = () => {
    draft.snapshot.questions.forEach((q, i) => {
      const status = statusOf(draft, q);
      const isFlagged = flagged(draft, q);
      const node = buttons[i];
      node.className = `nav-q ${status}${isFlagged ? ' flagged' : ''}${draft.focused === i + 1 ? ' current' : ''}`;
      node.setAttribute('aria-label', `Question ${i + 1}, ${STATUS_LABEL[status]}${isFlagged ? ', flagged' : ''}`);
      if (draft.focused === i + 1) node.setAttribute('aria-current', 'step');
      else node.removeAttribute('aria-current');
    });
  };
  refresh();
  const node = el('nav', { class: 'quiz-nav', 'aria-label': 'Quiz navigation' },
    el('h2', {}, 'Quiz navigation'),
    timerBox(draft),
    el('div', { class: 'nav-grid' }, buttons),
    el('ul', { class: 'legend' },
      el('li', {}, el('span', { class: 'key saved', 'aria-hidden': 'true' }), 'Filled: answered'),
      el('li', {}, el('span', { class: 'key incomplete', 'aria-hidden': 'true' }), 'Dashed: incomplete'),
      el('li', {}, el('span', { class: 'key current', 'aria-hidden': 'true' }), 'Outline: current'),
      el('li', {}, '⚑ flagged')),
    onFinish ? button('Finish attempt...', onFinish, { class: 'btn link' }) : null);
  return { node, refresh };
}

export function quizView(app, draft) {
  const { examId, snapshot } = draft;
  const persist = () => {
    const ok = save(examId);
    saveState.textContent = ok && open(examId).state === 'ok' ? 'Saved on this device' : 'Not saved on this device';
  };
  const saveState = el('p', { class: 'save-state', role: 'status' });

  const show = () => { location.hash = route(examId, draft.view, draft.attemptId); };
  const finish = () => { draft.view = 'summary'; persist(); show(); };
  const jump = (number) => {
    const page = snapshot.pages.findIndex((p) => p.includes(number)) + 1;
    draft.focused = number;
    const changedPage = page !== draft.page;
    draft.page = page;
    persist();
    if (changedPage) app.render();
    const target = document.getElementById(`q${number}`);
    target.scrollIntoView({ block: 'start' });
    target.focus({ preventScroll: true });
    nav.refresh();
  };
  // After a re-render the current nav instance is the live one.
  const nav = navPanel(draft, (n) => app.quizJump(n), finish);
  app.quizJump = jump;

  const questions = snapshot.pages[draft.page - 1].map((number) => {
    const q = snapshot.questions[number - 1];
    const statusText = el('p', { class: 'q-status' }, STATUS_LABEL[statusOf(draft, q)]);
    const flag = button('', () => {
      draft.flags = flagged(draft, q) ? draft.flags.filter((s) => s !== q.slotId) : [...draft.flags, q.slotId];
      paintFlag();
      nav.refresh();
      persist();
    }, { class: 'btn link flag' });
    const paintFlag = () => {
      flag.textContent = flagged(draft, q) ? '⚑ Remove flag' : '⚐ Flag question';
      flag.setAttribute('aria-pressed', String(flagged(draft, q)));
    };
    paintFlag();
    const update = (value) => {
      draft.answers[q.slotId] = value;
      statusText.textContent = STATUS_LABEL[statusOf(draft, q)];
      nav.refresh();
      persist();
    };
    return el('section', {
      class: 'question', id: `q${number}`, tabindex: '-1', 'aria-label': `Question ${number}`,
      onfocusin: () => {
        if (draft.focused === number) return;
        draft.focused = number;
        nav.refresh();
        persist();
      },
    },
    el('div', { class: 'info' },
      el('h2', {}, 'Question ', el('span', { class: 'q-number' }, String(number))),
      statusText,
      el('p', {}, `Marked out of ${marks(q.marks)}`),
      flag),
    el('div', { class: 'body' },
      el('div', { class: 'prompt' }, richText(q.promptLatex)),
      diagram(q),
      controls(q, draft.answers[q.slotId] ?? emptyResponse(q), update)));
  });

  const turn = (page) => {
    draft.page = page;
    draft.focused = snapshot.pages[page - 1][0];
    persist();
    app.render();
    jumpTop();
  };
  const jumpTop = () => {
    window.scrollTo(0, 0);
    document.getElementById(`q${draft.focused}`)?.focus({ preventScroll: true });
  };

  return el('div', { class: 'quiz' },
    el('div', { class: 'quiz-head' },
      breadcrumb(snapshot.title), pageHeading(snapshot.title),
      el('p', {}, `Page ${draft.page} of ${snapshot.pages.length}`), saveState),
    nav.node,
    el('div', { class: 'questions' }, questions,
      el('div', { class: 'actions page-actions' },
        draft.page > 1 ? button('Previous page', () => turn(draft.page - 1)) : null,
        draft.page < snapshot.pages.length
          ? primaryButton('Next page', () => turn(draft.page + 1)) : primaryButton('Finish attempt...', finish))));
}

export function summaryView(app, draft) {
  const { examId, attemptId, snapshot } = draft;
  const backTo = (number) => {
    draft.view = 'quiz';
    if (number) {
      draft.focused = number;
      draft.page = snapshot.pages.findIndex((p) => p.includes(number)) + 1;
    }
    save(examId);
    app.pendingFocus = draft.focused;
    location.hash = route(examId, 'quiz', attemptId);
  };
  const rows = snapshot.questions.map((q, i) => el('tr', {},
    el('th', { scope: 'row' }, el('a', {
      href: route(examId, 'quiz', attemptId),
      onclick: (event) => { event.preventDefault(); backTo(i + 1); },
    }, String(i + 1))),
    el('td', {}, STATUS_LABEL[statusOf(draft, q)]),
    el('td', {}, flagged(draft, q) ? '⚑ Flagged' : '—')));

  const submit = primaryButton('Submit all and finish', async () => {
    const count = (status) => snapshot.questions.filter((q) => statusOf(draft, q) === status).length;
    const ok = await confirmDialog({
      title: 'Submit all your answers and finish?',
      lines: [
        `Unanswered questions: ${count('unanswered')}. Incomplete questions: ${count('incomplete')}.`,
        snapshot.questions.some((q) => q.inputType === 'short_answer_table')
          ? 'Blanks earn zero, completed table cells still count, and submitted answers are locked.'
          : 'Blanks earn zero and submitted answers are locked.',
      ],
      confirmLabel: 'Submit all and finish',
    });
    if (!ok) return;
    submit.disabled = true;
    if (submitAttempt(examId, attemptId)) location.hash = route(examId, 'review', attemptId);
    else submit.disabled = false;
  });

  return el('div', { class: 'wrap' },
    breadcrumb(snapshot.title, 'Summary of attempt'), pageHeading(snapshot.title),
    el('h2', {}, 'Summary of attempt'),
    timerBox(draft),
    el('div', { class: 'scroll' }, el('table', { class: 'data summary' },
      el('thead', {}, el('tr', {}, ['Question', 'Status', 'Flag'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, rows))),
    el('div', { class: 'actions' }, button('Return to attempt', () => backTo()), submit));
}
