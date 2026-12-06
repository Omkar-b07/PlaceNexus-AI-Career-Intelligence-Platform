import assert from 'node:assert/strict';
import test from 'node:test';
import { InterviewSession } from '../../frontend/src/components/interviewSession.ts';

function response(answer) {
  return { source: 'Gemini evaluation', isCorrect: null, feedback: { clarity: answer },
    referenceAnswer: 'Reviewed approach', explanation: 'Reviewed guidance' };
}

function interview(id, types, overrides = {}) {
  const session = { id, questions: types.map((type, index) => ({ id: 'q' + index, type })) };
  const api = {
    save: async () => ({ saved: 1, stale: [] }),
    evaluate: async (_module, _id, answer) => response(answer),
    submit: async (_module, sessionId, input) => ({ sessionId, answers: input.answers }),
    ...overrides
  };
  return new InterviewSession(session, api);
}

test('drafts, MCQ selections, feedback, completion and errors start empty for each mock', async () => {
  const types = ['descriptive', 'mcq'];
  const first = interview('s1', types);
  first.edit('First mock only');
  await first.evaluate();
  first.next();
  first.edit('B');
  await first.evaluate();
  await first.complete();
  assert.deepEqual(first.getSnapshot().result.answers, { q0: 'First mock only', q1: 'B' });
  const second = interview('s2', types);
  assert.deepEqual(second.getSnapshot(), { index: 0, answers: {}, versions: {}, pending: null, feedback: null,
    error: '', completing: false, result: null });
  second.edit('New mock');
  await second.evaluate();
  second.next();
  assert.equal(second.getSnapshot().answers.q1, undefined);
});

test('edits invalidate feedback for written and MCQ answers and completion uses the visible revisions', async () => {
  const requests = [];
  const run = interview('s1', ['descriptive', 'mcq'], {
    submit: async (...args) => { requests.push(args); return { sessionId: 's1' }; }
  });
  run.edit('First draft');
  await run.evaluate();
  run.edit('Revised draft');
  assert.equal(run.getSnapshot().feedback, null);
  run.next();
  assert.equal(run.getSnapshot().index, 0);
  await run.evaluate();
  run.next();
  run.edit('A');
  await run.evaluate();
  run.edit('B');
  assert.equal(run.getSnapshot().feedback, null);
  await run.complete();
  assert.equal(requests.length, 0);
  await run.evaluate();
  run.edit('B');
  assert.equal(run.getSnapshot().feedback.feedback.clarity, 'B');
  await run.complete();
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0][2].answers, { q0: 'Revised draft', q1: 'B' });
  assert.deepEqual(requests[0][2].answerVersions, { q0: 2, q1: 2 });
  assert.equal(requests[0][2].requireEvaluatedAnswers, true);
});

test('late feedback for the previous question cannot appear on the next question', async () => {
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const run = interview('s1', ['descriptive', 'mcq'], {
    evaluate: async (_module, id, answer, session, revision) => {
      if (revision === 1) { started.resolve([id, session]); return pending.promise; }
      return response(answer);
    }
  });
  run.edit('Old');
  const old = run.evaluate();
  assert.deepEqual(await started.promise, ['q0', 's1']);
  run.edit('Current');
  await run.evaluate();
  run.next();
  pending.resolve(response('Old'));
  await old;
  assert.equal(run.getSnapshot().index, 1);
  assert.equal(run.getSnapshot().feedback, null);
  assert.equal(run.getSnapshot().error, '');
});

test('a late response from an earlier mock cannot change the new mock or its pending request', async () => {
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const old = interview('s1', ['descriptive'], { evaluate: () => { started.resolve(); return pending.promise; } });
  old.edit('Same answer');
  const previous = old.evaluate();
  await started.promise;
  old.leave();
  const current = interview('s2', ['descriptive']);
  current.edit('Same answer');
  await current.evaluate();
  pending.resolve(response('Wrong session'));
  await previous;
  assert.equal(old.getSnapshot().feedback, null);
  assert.equal(current.getSnapshot().feedback.feedback.clarity, 'Same answer');
});

test('evaluation and completion each send one request for an unchanged answer, including rapid clicks', async () => {
  const pending = Promise.withResolvers();
  const completed = Promise.withResolvers();
  const evaluating = Promise.withResolvers();
  const calls = { save: 0, evaluate: 0, submit: 0 };
  const run = interview('s1', ['descriptive'], {
    save: async () => { calls.save++; return { stale: [], saved: 1 }; },
    evaluate: () => { calls.evaluate++; evaluating.resolve(); return pending.promise; },
    submit: () => { calls.submit++; return completed.promise; }
  });
  run.edit('Answer');
  const first = run.evaluate();
  await run.evaluate();
  await run.complete();
  await evaluating.promise;
  assert.deepEqual(calls, { save: 1, evaluate: 1, submit: 0 });
  pending.resolve(response('Answer'));
  await first;
  await run.evaluate();
  const finishing = run.complete();
  run.edit('Too late');
  await run.complete();
  const result = { sessionId: 's1', results: [{ answer: 'Answer' }] };
  completed.resolve(result);
  await finishing;
  await run.complete();
  assert.deepEqual(calls, { save: 1, evaluate: 1, submit: 1 });
  assert.equal(run.getSnapshot().result, result);
  assert.deepEqual(run.getSnapshot().answers, { q0: 'Answer' });
});

test('a stale save cannot start Gemini, and a malformed evaluation can be retried', async () => {
  const saving = Promise.withResolvers();
  let evaluations = 0;
  const run = interview('s1', ['descriptive'], {
    save: (_m, _s, _a, versions) => versions.q0 === 1 ? saving.promise : Promise.resolve({ saved: 1, stale: [] }),
    evaluate: () => ++evaluations === 1 ? null : response('New')
  });
  run.edit('Old');
  const old = run.evaluate();
  run.edit('New');
  saving.resolve({ stale: [], saved: 1 });
  await old;
  assert.equal(evaluations, 0);
  await run.evaluate();
  assert.match(run.getSnapshot().error, /incomplete/);
  assert.equal(run.getSnapshot().feedback, null);
  await run.evaluate();
  assert.equal(run.getSnapshot().error, '');
  assert.equal(run.getSnapshot().feedback.feedback.clarity, 'New');
});

test('autosave, pause and evaluation share the same revision save and a failed draft save can be retried', async () => {
  let saves = 0;
  const saved = Promise.withResolvers();
  const run = interview('same', ['descriptive'], { save: async () => {
    if (++saves === 1) throw new Error('Connection lost');
    return saved.promise;
  } });
  run.enableAutosave(); run.edit('Current draft');
  assert.equal(await run.flushDraft(), false);
  assert.equal(run.unsaved, true);
  const retry = run.flushDraft(), evaluation = run.evaluate();
  saved.resolve({ saved: 1, stale: [] });
  await Promise.all([retry, evaluation]);
  assert.equal(saves, 2);
  assert.equal(run.unsaved, false);
  assert.equal(run.getSnapshot().error, '');
  assert.equal(run.getSnapshot().feedback.feedback.clarity, 'Current draft');
  run.leave();
});

test('a refreshed interview retrieves an in-flight evaluation without issuing a second Gemini request', async () => {
  const session = { id: 'recover', questions: [{ id: 'q' }], answers: { q: 'Draft' }, answerVersions: { q: 2 },
    currentQuestionIndex: 0, pendingEvaluationIds: ['q'] };
  const fetched = Promise.withResolvers();
  let reads = 0;
  const run = new InterviewSession(session, {
    retrieve() { reads++; return fetched.promise; }, evaluate() { assert.fail('duplicate evaluation'); }
  }, session);
  assert.equal(run.awaitingFeedback, true);
  await run.evaluate();
  const pending = run.checkFeedback();
  await run.checkFeedback();
  fetched.resolve({ ...session, pendingEvaluationIds: [], evaluations: { q: response('Draft') } });
  await pending;
  assert.equal(reads, 1);
  assert.equal(run.awaitingFeedback, false);
  assert.deepEqual(run.getSnapshot().feedback, response('Draft'));
});
