import assert from 'node:assert/strict';
import test from 'node:test';
import { remainingSeconds, synchronizeClock } from '../../frontend/src/components/preparationClock.ts';
import { InterviewSession } from '../../frontend/src/components/interviewSession.ts';

test('one delayed timer callback accounts for all elapsed time, browser clock skew, and device sleep', context => {
  let wall = Date.UTC(2030, 0, 1), monotonic = 123;
  const serverNow = Date.UTC(2026, 0, 1);
  context.mock.method(Date, 'now', () => wall);
  context.mock.method(performance, 'now', () => monotonic);
  const session = { serverNow: new Date(serverNow).toISOString(), deadlineAt: new Date(serverNow + 60_000).toISOString() };
  const clock = synchronizeClock(session);
  assert.equal(remainingSeconds(clock), 60);
  wall += 38_700;
  monotonic += 38_700;
  assert.equal(remainingSeconds(clock), 22);
  const refreshed = synchronizeClock({ ...session, serverNow: new Date(serverNow + 38_700).toISOString() });
  assert.equal(remainingSeconds(refreshed), 22);
  wall += 30_000;
  assert.equal(remainingSeconds(refreshed), 0);
  wall -= 90_000;
  monotonic += 30_000;
  assert.equal(remainingSeconds(refreshed), 0);
  assert.equal(remainingSeconds(synchronizeClock({ ...session, deadlineAt: null })), null);
});

test('a resumed interview uses its saved session and revisions, and sends no elapsed-time claim', async () => {
  const evaluation = { source: 'Reviewed answer key', isCorrect: true, referenceAnswer: 'A', explanation: 'Guidance', feedback: {} };
  const saved = { id: 'original', questions: [{ id: 'q1' }, { id: 'q2' }], startedAt: '2026-01-01T12:00:00Z',
    answers: { q1: 'A', q2: 'A' }, answerVersions: { q1: 1, q2: 3 }, evaluations: { q1: evaluation, q2: evaluation } };
  let payload;
  const run = new InterviewSession(saved, { submit: async (_module, id, input) => { payload = input; return { sessionId: id }; } }, saved);
  assert.equal(run.getSnapshot().index, 1);
  await run.complete();
  assert.equal(run.getSnapshot().result.sessionId, saved.id);
  assert.equal(run.session.startedAt, saved.startedAt);
  assert.deepEqual(payload, { answers: saved.answers, answerVersions: saved.answerVersions, requireEvaluatedAnswers: true });
});
