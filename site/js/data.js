// Manifest + paper loading and structural validation. No exam content lives here.
import { allowedFiles, moduleOf } from './modules.js';
import { isCorrectChoice } from './grading.js';

export const examIdOf = (file) => file.replace(/\.json$/, '');

const manifestUrl = (module) => new URL(module.manifest, document.baseURI);

async function fetchJson(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url.pathname.split('/').pop()}`);
  return response.json();
}

export async function loadManifest(module) {
  const data = await fetchJson(manifestUrl(module));
  const allowed = allowedFiles(module);
  if (!isObject(data) || Object.keys(data).join() !== 'exams' || !Array.isArray(data.exams)) {
    throw new Error('manifest.json must be {"exams": [ ... ]}');
  }
  const files = [...new Set(data.exams.filter((f) => allowed.includes(f)))].sort();
  const rejected = data.exams.filter((f) => !allowed.includes(f));
  return { files, rejected };
}

export async function loadPaper(file) {
  const module = moduleOf(examIdOf(file));
  if (!module?.manifest || !allowedFiles(module).includes(file)) throw new Error('File name not allowed');
  const paper = await fetchJson(new URL(file, manifestUrl(module)));
  validatePaper(paper, examIdOf(file));
  return paper;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && /\S/.test(v);
const unique = (list) => new Set(list).size === list.length;
const ID = /^[a-z][a-z0-9_]*$/;

function need(condition, message) {
  if (!condition) throw new Error(message);
}

// Saved snapshots from before timed mode have no timeLimitMinutes; published papers must.
export function validatePaper(paper, examId, { snapshot = false } = {}) {
  need(isObject(paper), 'Paper is not an object');
  need(paper.examId === examId, 'examId does not match the file name');
  need(isText(paper.title) && isText(paper.subtitle), 'Missing title or subtitle');
  // Foundation of Computing (no prefix) keeps its fixed 10-question, 100-mark format.
  const fixed = moduleOf(examId)?.prefix === '';
  const count = Array.isArray(paper.questions) ? paper.questions.length : 0;
  if (fixed) need(paper.totalMarks === 100 && paper.questionCount === 10 && count === 10, 'Expected 10 questions and 100 marks');
  need(count > 0, 'Expected at least one question');
  need(paper.questionCount === undefined || paper.questionCount === count, 'questionCount does not match the questions');
  const limit = paper.timeLimitMinutes;
  need((snapshot && limit === undefined) || (Number.isInteger(limit) && limit > 0), 'timeLimitMinutes must be a positive integer');
  const weeks = paper.weeksCovered;
  need((!fixed && weeks === undefined) || (Array.isArray(weeks) && weeks.every(isText)), 'Invalid weeksCovered');
  if (fixed) need(JSON.stringify(paper.pages) === '[[1,2,3,4,5],[6,7,8,9,10]]', 'Unsupported page split');
  need(Array.isArray(paper.pages) && paper.pages.every((p) => Array.isArray(p) && p.length)
    && paper.pages.flat().join() === paper.questions.map((_, i) => i + 1).join(), 'pages must list every question once, in order');
  need(paper.questions.every(isObject), 'Invalid question entry');
  need(unique(paper.questions.map((q) => q.slotId)), 'Duplicate slotId');
  paper.questions.forEach((q, i) => {
    try { validateQuestion(q, examId, fixed); } catch (error) { throw new Error(`Question ${i + 1}: ${error.message}`); }
  });
  need(paper.totalMarks === undefined || paper.totalMarks === paper.questions.reduce((sum, q) => sum + q.marks, 0),
    'totalMarks does not match the question marks');
}

function validateQuestion(q, examId, fixed) {
  need(typeof q.slotId === 'string' && q.slotId.startsWith(`${examId}_`) && /^[A-Za-z0-9_]+$/.test(q.slotId)
    && (!fixed || /_W(0[1-9]|10)$/.test(q.slotId)), 'invalid slotId');
  if (fixed || q.inputType === 'checkbox') need(q.marks === 10, 'marks must be 10');
  need(Number.isInteger(q.marks) && q.marks > 0, 'marks must be a positive integer');
  need(isText(q.promptLatex) && isText(q.solutionLatex), 'missing prompt or solution');
  need((!fixed && q.commonTraps === undefined)
    || (Array.isArray(q.commonTraps) && q.commonTraps.length && q.commonTraps.every(isText)), 'missing commonTraps');
  need(q.diagramSvg === undefined || q.diagramSvg === null || isText(q.diagramSvg), 'invalid diagramSvg');
  need((q.inputType === 'single_choice' && q.optionFeedback === undefined)
    || (isObject(q.optionFeedback) && Object.values(q.optionFeedback).every(isText)), 'invalid optionFeedback');
  const validator = { checkbox: validateCheckbox, numeric: validateNumeric, short_answer_table: validateTable,
    single_choice: validateSingleChoice }[q.inputType];
  need(validator, `unsupported inputType "${q.inputType}"`);
  validator(q);
}

function needFeedback(q, keys) {
  need(keys.every((k) => isText(q.optionFeedback[k])) && Object.keys(q.optionFeedback).length === keys.length,
    'optionFeedback keys do not match');
}

function validateCheckbox(q) {
  need(Array.isArray(q.options) && q.options.length >= 4 && q.options.length <= 6, 'expected 4 to 6 options');
  for (const o of q.options) {
    need(isObject(o) && ID.test(o.id) && isText(o.labelLatex) && typeof o.isCorrect === 'boolean', 'invalid option');
    need(o.isCorrect ? [3, 4, 5, 10].includes(o.weight) : [-5, -10].includes(o.weight), `invalid weight on ${o.id}`);
  }
  need(unique(q.options.map((o) => o.id)), 'duplicate option id');
  const key = q.options.filter((o) => o.isCorrect).map((o) => o.weight).sort((a, b) => a - b).join();
  need(['10', '5,5', '3,3,4'].includes(key), 'correct weights must be 10, 5+5 or 3+3+4');
  needFeedback(q, q.options.map((o) => o.id));
}

function validateSingleChoice(q) {
  need(Array.isArray(q.options) && q.options.length >= 2, 'expected at least 2 options');
  for (const o of q.options) {
    need(isObject(o) && ID.test(o.id) && isText(o.labelLatex), 'invalid option');
  }
  need(unique(q.options.map((o) => o.id)), 'duplicate option id');
  need(q.options.filter(isCorrectChoice).length === 1, 'exactly one option must be correct');
  if (q.optionFeedback !== undefined) needFeedback(q, q.options.map((o) => o.id));
}

function validateNumeric(q) {
  need(Number.isSafeInteger(q.correctInteger), 'correctInteger must be a safe integer');
  need(q.tolerance === undefined || q.tolerance === 0, 'only zero tolerance is supported');
  need(q.formatHint === undefined || isText(q.formatHint), 'invalid formatHint');
  needFeedback(q, ['answer']);
}

function validateTable(q) {
  need(Array.isArray(q.header) && q.header.length >= 2 && q.header.every(isText), 'invalid header');
  need(Array.isArray(q.rows) && q.rows.length, 'missing rows');
  const used = [];
  for (const row of q.rows) {
    need(Array.isArray(row) && row.length === q.header.length, 'table must be rectangular');
    for (const cell of row) {
      need(isObject(cell) && Object.keys(cell).length === 1, 'invalid cell');
      if ('blankId' in cell) used.push(cell.blankId);
      else need(isText(cell.fixedLatex), 'invalid fixed cell');
    }
  }
  need(Array.isArray(q.blanks) && q.blanks.length, 'missing blanks');
  for (const b of q.blanks) {
    need(isObject(b) && ID.test(b.id), 'invalid blank');
    need(Array.isArray(b.acceptedAnswers) && b.acceptedAnswers.length && b.acceptedAnswers.every(isText), 'invalid acceptedAnswers');
    need(Number.isInteger(b.marks) && b.marks >= 1 && b.marks <= 10, 'invalid blank marks');
  }
  const ids = q.blanks.map((b) => b.id);
  need(unique(ids) && unique(used) && used.length === ids.length && used.every((id) => ids.includes(id)),
    'cells and blanks do not match one-to-one');
  need(q.blanks.reduce((sum, b) => sum + b.marks, 0) === q.marks, 'blank marks must sum to the question marks');
  need(typeof q.normalization?.caseSensitive === 'boolean'
    && ['trim', 'collapse', 'remove'].includes(q.normalization.whitespace), 'invalid normalization');
  needFeedback(q, ids);
}
