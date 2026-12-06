import type { PrepSession, StoredPrepSession, PrepResult, PrepDashboard, PrepHistoryItem, PreparationAvailability, ActivePrepSession } from './api'

type Row = Record<string, unknown>
const record = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v)
const string = (v: unknown): v is string => typeof v === 'string'
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const date = (v: unknown) => string(v) && Number.isFinite(Date.parse(v))
const nullableCount = (v: unknown) => v === null || count(v)
const strings = (v: unknown) => Array.isArray(v) && v.every(string)
function requireData(valid: unknown, name: string): asserts valid {
  if (!valid) throw new Error('The ' + name + ' response was incomplete. Please retry.')
}

export function readResult(value: PrepResult, id: string) {
  requireData(record(value) && value.sessionId === id && ['submitted','expired'].includes(value.completionReason)
    && [value.total, value.attempted, value.correct, value.incorrect, value.unattempted].every(count)
    && [value.accuracy, value.elapsedSeconds, value.averageTimePerQuestion].every(nullableCount)
    && Array.isArray(value.results) && value.results.every(r => record(r) && string(r.questionId)
      && (r.question == null || string(r.question)) && (r.answer == null || string(r.answer))
      && (r.correctAnswer == null || string(r.correctAnswer)) && (r.explanation == null || string(r.explanation))
      && (r.isCorrect == null || typeof r.isCorrect === 'boolean')), 'result')
  return value
}

export function readSession<T extends PrepSession>(s: T, module: 'aptitude' | 'interview', completed = false) {
  requireData(record(s) && string(s.id) && !!s.id && string(s.mode) && date(s.serverNow)
    && (s.deadlineAt === null || date(s.deadlineAt))
    && (completed || module !== 'aptitude' || !['timed','mock'].includes(s.mode) || date(s.deadlineAt))
    && Array.isArray(s.questions)
    && (completed || s.questions.length > 0) && s.questions.every(q => record(q) && string(q.id) && !!q.id
      && string(q.question) && string(q.category) && string(q.topic) && ['mcq','descriptive','discussion'].includes(q.type)
      && strings(q.options) && (q.type !== 'mcq' || q.options.length >= 2)
      && (q.supportingData == null || record(q.supportingData) && Object.values(q.supportingData).every(Number.isFinite))), 'session')
  return s
}

export function readStoredSession(s: StoredPrepSession, id: string, module: 'aptitude' | 'interview') {
  requireData(record(s) && s.id === id && ['active','expired','completed'].includes(s.status)
    && record(s.answers) && Object.values(s.answers).every(string)
    && record(s.answerVersions) && Object.values(s.answerVersions).every(count)
    && (s.evaluations == null || record(s.evaluations)) && (s.pendingEvaluationIds == null || strings(s.pendingEvaluationIds)), 'saved session')
  readSession(s, module, s.status === 'completed')
  if (s.status === 'completed') readResult(s.result!, id)
  else {
    requireData(s.result == null && (s.status !== 'expired' || module === 'aptitude' && date(s.deadlineAt)), 'session status')
    requireData(s.currentQuestionIndex == null || count(s.currentQuestionIndex) && s.currentQuestionIndex < s.questions.length, 'saved position')
  }
  return s
}

export function readActiveList(value: { items: ActivePrepSession[] }) {
  requireData(record(value) && Array.isArray(value.items) && value.items.every(s => record(s) && string(s.id)
    && string(s.mode) && count(s.questionCount) && ['active','expired'].includes(s.status) && (s.startedAt == null || date(s.startedAt))), 'active sessions')
  return value.items
}

export function readDashboard(value: PrepDashboard) {
  requireData(record(value) && strings(value.recommendedTopics) && record(value.categoryCounts)
    && Object.values(value.categoryCounts).every(count) && [value.availableQuestions, value.topicCount, value.totalQuestionsAttempted,
      value.correctAnswers, value.mockTestsCompleted, value.practiceSessionsCompleted, value.timedTestsCompleted, value.overallProgress].every(count)
    && nullableCount(value.accuracy) && nullableCount(value.averageTimePerQuestion), 'dashboard')
  return value
}

export function readTopics<T extends { availability: PreparationAvailability[] }>(value: T) {
  requireData(record(value) && Array.isArray(value.availability) && value.availability.every(r => record(r)
    && string(r.category) && string(r.topic) && ['Beginner','Intermediate','Advanced'].includes(r.difficulty) && count(r.count) && r.count > 0), 'topics')
  return value
}

export function readHistory(value: { items: PrepHistoryItem[] }) {
  requireData(record(value) && Array.isArray(value.items) && value.items.every(r => record(r) && string(r.id) && string(r.mode)
    && (r.title == null || string(r.title)) && (r.completedAt == null || date(r.completedAt))
    && [r.totalQuestions, r.correct, r.incorrect, r.unattempted, r.attempted].every(count)
    && nullableCount(r.accuracy) && nullableCount(r.elapsedSeconds)), 'history')
  return value.items
}
