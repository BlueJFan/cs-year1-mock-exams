// Attempt lifecycle on top of the storage record.
import { open, save } from './storage.js';
import { gradeAttempt, totalMarksOf } from './grading.js';

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const route = (examId, view, attemptId) => `#/${examId}/${view}${attemptId ? `/${attemptId}` : ''}`;

export const lastSubmitted = (record) => record.submitted.at(-1) ?? null;
export const bestAttempt = (record) => record.submitted.reduce(
  (best, a) => (best && best.total >= a.total ? best : a), null);

// Older submissions carry the matching paper's metadata in their saved snapshot.
export const attemptMaxMarks = (attempt) => attempt.totalMarks ?? totalMarksOf(attempt.snapshot);

export const isExpired = (draft) => draft?.mode === 'timed' && Date.now() >= Date.parse(draft.deadline);

export const secondsLeft = (deadline) => Math.max(0, Math.ceil((Date.parse(deadline) - Date.now()) / 1000));

export const formatClock = (seconds) => [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');

export function startAttempt(paper, mode = 'untimed') {
  const entry = open(paper.examId);
  if (entry.record.draft) return entry.record.draft;
  const draft = {
    attemptId: newId(), examId: paper.examId, startedAt: new Date().toISOString(), mode,
    page: 1, focused: 1, view: 'quiz', answers: {}, flags: [], snapshot: structuredClone(paper),
  };
  if (mode === 'timed') {
    draft.deadline = new Date(Date.parse(draft.startedAt) + paper.timeLimitMinutes * 60000).toISOString();
  }
  entry.record.draft = draft;
  if (save(paper.examId)) return draft;
  entry.record.draft = null;
  return null;
}

export function discardDraft(examId) {
  const entry = open(examId);
  const previous = entry.record.draft;
  entry.record.draft = null;
  if (!save(examId)) entry.record.draft = previous;
}

/** Appends the graded attempt once and clears the draft in the same write. */
export function submitAttempt(examId, attemptId) {
  const entry = open(examId);
  const { record } = entry;
  if (record.submitted.some((a) => a.attemptId === attemptId)) return true;
  const draft = record.draft;
  if (draft?.attemptId !== attemptId) return false;
  // An attempt that expired while the page was closed ended at its deadline, not now.
  const completedAt = isExpired(draft) ? draft.deadline : new Date().toISOString();
  record.submitted.push({ ...draft, completedAt, ...gradeAttempt(draft.snapshot, draft.answers) });
  record.draft = null;
  if (save(examId)) return true;
  record.submitted.pop();
  record.draft = draft;
  return false;
}
