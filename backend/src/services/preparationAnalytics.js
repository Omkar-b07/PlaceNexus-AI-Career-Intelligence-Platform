const minimumTopicAttempts = 3;

function timestamp(value) {
  if (value == null) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

export function deadlineFor(session) {
  if (session.module !== 'aptitude' || !['timed', 'mock'].includes(session.mode)) return null;
  const start = timestamp(session.startedAt);
  const legacyEnd = start !== null && session.durationSeconds > 0 ? start + session.durationSeconds * 1000 : 0;
  return new Date(timestamp(session.deadlineAt) ?? legacyEnd);
}

export function elapsedTime(session, completedAt) {
  const start = timestamp(session.startedAt);
  const end = timestamp(completedAt);
  if (start === null || end === null) return null;
  // New timed expirations record the deadline as completedAt. Older completed sessions
  // may legitimately have remained open longer, before deadlines were enforced.
  return Math.max(0, Math.floor((end - start) / 1000));
}

function scoreSummary(total, attempted, scoredAttempts, correct, elapsedSeconds, topicPerformance) {
  return { total, attempted, scoredAttempts, correct, incorrect: scoredAttempts - correct,
    unattempted: total - attempted, accuracy: scoredAttempts ? Math.round(correct / scoredAttempts * 100) : null,
    elapsedSeconds, averageTimePerQuestion: attempted && elapsedSeconds !== null ? Math.round(elapsedSeconds / attempted) : null, topicPerformance };
}

export function summarizeResults(results, elapsedSeconds) {
  let attempted = 0, scoredAttempts = 0, correct = 0;
  const topicPerformance = Object.create(null);
  for (const row of results) {
    if (!row.answer?.trim()) continue;
    attempted++;
    if (typeof row.isCorrect !== 'boolean') continue;
    scoredAttempts++;
    if (row.isCorrect) correct++;
    const topic = topicPerformance[row.topic] ??= { attempted: 0, correct: 0 };
    topic.attempted++;
    if (row.isCorrect) topic.correct++;
  }
  return scoreSummary(results.length, attempted, scoredAttempts, correct, elapsedSeconds, topicPerformance);
}

export function recordedSummary(session) {
  const elapsed = elapsedTime(session, session.completedAt);
  if (Array.isArray(session.results)) return summarizeResults(session.results, elapsed);
  // Summary-only history supplies counts but no evidence for individual question coverage.
  const old = session.analytics ?? {};
  const total = old.total ?? 0;
  const attempted = Math.min(total, old.attempted ?? 0);
  const scored = Math.min(attempted, old.scoredAttempts ?? (old.correct ?? 0) + (old.incorrect ?? 0));
  return scoreSummary(total, attempted, scored, Math.min(scored, old.correct ?? 0), elapsed, old.topicPerformance ?? {});
}

export function weakTopics(topics) {
  return Object.entries(topics)
    .filter(([, item]) => item.attempted >= minimumTopicAttempts && item.correct / item.attempted < 0.7)
    .sort((a, b) => a[1].correct / a[1].attempted - b[1].correct / b[1].attempted || a[0].localeCompare(b[0]))
    .map(([topic]) => topic);
}

export function historyItem(session, summary = recordedSummary(session)) {
  const { total, attempted, correct, incorrect, unattempted, accuracy, elapsedSeconds, averageTimePerQuestion } = summary;
  return { id: session.sessionId, title: session.title, mode: session.mode, completedAt: session.completedAt,
    completionReason: session.completionReason ?? 'submitted', totalQuestions: total, attempted, correct, incorrect, unattempted,
    accuracy, elapsedSeconds, averageTimePerQuestion };
}

export async function summarizeDashboard(completedSessions, activeIds) {
  const covered = new Set();
  const topics = Object.create(null);
  const recentActivity = [];
  let attempted = 0, scored = 0, correct = 0, timedAttempts = 0, seconds = 0;
  let practiceSessionsCompleted = 0, timedTestsCompleted = 0, mockTestsCompleted = 0;
  for await (const session of completedSessions) {
    const summary = recordedSummary(session);
    if (recentActivity.length < 5) recentActivity.push(historyItem(session, summary));
    attempted += summary.attempted;
    scored += summary.scoredAttempts;
    correct += summary.correct;
    if (summary.attempted && summary.elapsedSeconds !== null) {
      timedAttempts += summary.attempted;
      seconds += summary.elapsedSeconds;
    }
    if (session.mode === 'mock') mockTestsCompleted++;
    else if (session.mode === 'timed') timedTestsCompleted++;
    else practiceSessionsCompleted++;
    for (const row of session.results ?? []) {
      if (row.answer?.trim() && activeIds.has(row.questionId)) covered.add(row.questionId);
    }
    for (const [name, score] of Object.entries(summary.topicPerformance)) {
      if (!score.attempted) continue;
      const topic = topics[name] ??= { attempted: 0, correct: 0 };
      topic.correct += score.correct;
      topic.attempted += score.attempted;
    }
  }
  const topicPerformance = Object.entries(topics).map(([topic, item]) => ({
    topic, ...item, accuracy: Math.round(item.correct / item.attempted * 100)
  })).sort((a, b) => a.accuracy - b.accuracy || a.topic.localeCompare(b.topic));
  return { totalQuestionsAttempted: attempted, correctAnswers: correct, accuracy: scored ? Math.round(correct / scored * 100) : null,
    averageTimePerQuestion: timedAttempts ? Math.round(seconds / timedAttempts) : null,
    overallProgress: activeIds.size ? Math.round(covered.size / activeIds.size * 100) : 0,
    practiceSessionsCompleted, timedTestsCompleted, mockTestsCompleted, topicPerformance,
    recommendedTopics: weakTopics(topics).slice(0, 4), recentActivity };
}
