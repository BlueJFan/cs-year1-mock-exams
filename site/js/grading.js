// Pure grading and response-status functions (no DOM, no storage).

export function emptyResponse(question) {
  if (question.inputType === 'checkbox') return [];
  return question.inputType === 'short_answer_table' ? {} : '';
}

const INTEGER = /^[+-]?[0-9]+$/;

/** Resolve the paper's maximum from its declared total or its question marks. */
export function totalMarksOf(paper) {
  if (Number.isFinite(paper.totalMarks)) return paper.totalMarks;
  const { questions } = paper;
  if (questions?.length && questions.every((q) => Number.isFinite(q.marks))) {
    return questions.reduce((sum, q) => sum + q.marks, 0);
  }
  return 100;
}

export const isCorrectChoice = (option) => option.correct === true || option.weight > 0;

export function normalise(value, { caseSensitive, whitespace }) {
  let out = value.trim();
  if (whitespace === 'collapse') out = out.replace(/\s+/g, ' ');
  if (whitespace === 'remove') out = out.replace(/\s+/g, '');
  return caseSensitive ? out : out.toLowerCase();
}

export function gradeQuestion(question, response = emptyResponse(question)) {
  if (question.inputType === 'checkbox') {
    const selected = new Set(response);
    const contributions = {};
    let raw = 0;
    for (const option of question.options) {
      contributions[option.id] = selected.has(option.id) ? option.weight : 0;
      raw += contributions[option.id];
    }
    return { score: Math.max(0, raw), raw, contributions };
  }
  if (question.inputType === 'single_choice') {
    const correct = question.options.some((o) => o.id === response && isCorrectChoice(o));
    return { score: correct ? question.marks : 0, correct };
  }
  if (question.inputType === 'numeric') {
    const text = response.trim();
    const correct = INTEGER.test(text) && BigInt(text) === BigInt(question.correctInteger);
    return { score: correct ? question.marks : 0, correct };
  }
  const cells = {};
  let score = 0;
  for (const blank of question.blanks) {
    const given = normalise(response[blank.id] ?? '', question.normalization);
    const hit = given !== '' && blank.acceptedAnswers.some((a) => normalise(a, question.normalization) === given);
    cells[blank.id] = hit ? blank.marks : 0;
    score += cells[blank.id];
  }
  return { score, cells };
}

export function gradeAttempt(paper, answers) {
  const breakdown = {};
  let total = 0;
  for (const question of paper.questions) {
    breakdown[question.slotId] = gradeQuestion(question, answers[question.slotId]);
    total += breakdown[question.slotId].score;
  }
  return { total, totalMarks: totalMarksOf(paper), breakdown };
}

/** 'unanswered' | 'incomplete' | 'saved' — says nothing about correctness. */
export function responseStatus(question, response = emptyResponse(question)) {
  if (question.inputType === 'checkbox') return response.length ? 'saved' : 'unanswered';
  if (question.inputType === 'single_choice') return response ? 'saved' : 'unanswered';
  if (question.inputType === 'numeric') {
    const text = response.trim();
    if (!text) return 'unanswered';
    return INTEGER.test(text) ? 'saved' : 'incomplete';
  }
  const filled = question.blanks.filter((b) => (response[b.id] ?? '').trim()).length;
  if (!filled) return 'unanswered';
  return filled === question.blanks.length ? 'saved' : 'incomplete';
}

export const STATUS_LABEL = { unanswered: 'Not yet answered', saved: 'Answer saved', incomplete: 'Incomplete' };
