// One localStorage record per paper: { version, draft, submitted[] }.
import { validatePaper } from './data.js';
import { gradeAttempt } from './grading.js';

const keyOf = (examId) => `foc:v1:${examId}`;
const cache = new Map(); // examId -> { record, raw, state: 'ok'|'unsaved'|'stale'|'corrupt' }
let onChange = () => {};

export const onStorageStateChange = (fn) => { onChange = fn; };

const emptyRecord = () => ({ version: 1, draft: null, submitted: [] });

function setState(entry, state) {
  if (entry.state === state) return;
  entry.state = state;
  onChange();
}

export function open(examId) {
  if (cache.has(examId)) return cache.get(examId);
  const entry = { record: emptyRecord(), raw: undefined, state: 'ok' };
  cache.set(examId, entry);
  try {
    entry.raw = localStorage.getItem(keyOf(examId));
  } catch {
    entry.state = 'unsaved';
  }
  if (entry.raw) {
    try {
      const record = JSON.parse(entry.raw);
      validateRecord(record, examId);
      entry.record = record;
    } catch {
      entry.state = 'corrupt';
    }
  }
  if (entry.state !== 'ok') queueMicrotask(onChange);
  return entry;
}

/** Returns false when nothing may be changed (stale or corrupt); 'unsaved' still counts as accepted. */
export function save(examId) {
  const entry = open(examId);
  if (entry.state === 'stale' || entry.state === 'corrupt') return false;
  const key = keyOf(examId);
  try {
    const current = localStorage.getItem(key);
    // Somebody else changed the record since we read it: never overwrite.
    if (current !== (entry.raw ?? null)) {
      setState(entry, 'stale');
      return false;
    }
    const next = JSON.stringify(entry.record);
    localStorage.setItem(key, next);
    entry.raw = next;
    setState(entry, 'ok');
  } catch {
    setState(entry, 'unsaved');
  }
  return true;
}

/** Keeps the unreadable data under a separate key, then starts an empty record. */
export function setAsideCorrupt(examId) {
  const entry = open(examId);
  localStorage.setItem(`${keyOf(examId)}:corrupt:${Date.now()}`, entry.raw);
  localStorage.removeItem(keyOf(examId));
  cache.delete(examId);
  onChange();
}

export const problems = () => [...cache].filter(([, e]) => e.state !== 'ok').map(([examId, e]) => ({ examId, state: e.state }));

window.addEventListener('storage', (event) => {
  for (const [examId, entry] of cache) {
    if (event.key === null || event.key === keyOf(examId)) {
      if (event.newValue !== entry.raw) setState(entry, 'stale');
    }
  }
});

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDate = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
function need(condition) {
  if (!condition) throw new Error('corrupt record');
}

function validateRecord(record, examId) {
  need(isObject(record) && record.version === 1 && Array.isArray(record.submitted));
  if (record.draft !== null) validateAttempt(record.draft, examId);
  record.submitted.forEach((attempt) => {
    validateAttempt(attempt, examId);
    need(isDate(attempt.completedAt) && isObject(attempt.breakdown));
    const graded = gradeAttempt(attempt.snapshot, attempt.answers);
    need(graded.total === attempt.total);
    need(attempt.snapshot.questions.every((q) => isObject(attempt.breakdown[q.slotId])));
  });
}

function validateAttempt(a, examId) {
  need(isObject(a) && typeof a.attemptId === 'string' && /^[\w-]+$/.test(a.attemptId));
  need(a.examId === examId && isDate(a.startedAt));
  need(a.view === 'quiz' || a.view === 'summary');
  validatePaper(a.snapshot, examId, { snapshot: true });
  need(Number.isInteger(a.page) && a.page >= 1 && a.page <= a.snapshot.pages.length);
  need(Number.isInteger(a.focused) && a.focused >= 1 && a.focused <= a.snapshot.questions.length);
  need(a.mode === undefined || a.mode === 'untimed' || (a.mode === 'timed' && isDate(a.deadline)));
  need(isObject(a.answers) && Array.isArray(a.flags));
  const questions = new Map(a.snapshot.questions.map((q) => [q.slotId, q]));
  need(a.flags.every((slot) => questions.has(slot)));
  for (const [slot, response] of Object.entries(a.answers)) {
    const q = questions.get(slot);
    need(q);
    if (q.inputType === 'checkbox') need(Array.isArray(response) && response.every((id) => q.options.some((o) => o.id === id)));
    else if (q.inputType === 'numeric') need(typeof response === 'string');
    else if (q.inputType === 'single_choice') need(response === '' || q.options.some((o) => o.id === response));
    else need(isObject(response) && Object.entries(response).every(([id, v]) => typeof v === 'string' && q.blanks.some((b) => b.id === id)));
  }
}
