import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, beforeEach, mock, test } from 'node:test';
import { MongoClient } from 'mongodb';
import app from '../src/app.js';
import { createSession } from '../src/services/authService.js';
import { PREPARATION_QUESTION_BANK } from '../src/services/preparationQuestionBank.js';

// Exercise the mounted routes and authentication. Only the Mongo driver boundary is faked.
const sessions = [];
let questions;
let beforeNextWrite;
let beforeNextInsert;
let completionWrites;
let databaseNow;
let server;
let base;
const tokens = {};
const users = ['owner', 'other'].map((id) => ({ _id: id, email: id + '@example.invalid', role: 'STUDENT' }));
const previousEnv = { MONGODB_URI: process.env.MONGODB_URI, AUTH_SECRET: process.env.AUTH_SECRET };

function matches(document, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === '$expr') {
      assert.equal(value.$lt[0], '$$NOW');
      return (databaseNow ?? new Date()) < value.$lt[1].$literal;
    }
    const actual = key.split('.').reduce((parent, field) => parent?.[field], document);
    return value && typeof value === 'object' && '$exists' in value ? (actual !== undefined) === value.$exists : actual === value;
  });
}

const sessionCollection = {
  aggregate(pipeline) {
    if (pipeline[1].$sort) {
      const rows = orderedActive(pipeline[0].$match);
      return { toArray: async () => rows.map(s => ({ id: s.sessionId, module: s.module, mode: s.mode, startedAt: s.startedAt,
        deadlineAt: s.deadlineAt, durationSeconds: s.durationSeconds, serverNow: databaseNow ?? new Date(), questionCount: s.questions.length })) };
    }
    assert.deepEqual(pipeline.slice(1), [{ $limit: 1 }, { $set: { serverNow: '$$NOW' } }]);
    return { next() {
      const row = sessionCollection.findOne(pipeline[0].$match);
      return row && { ...row, serverNow: databaseNow ?? new Date() };
    } };
  },
  find(filter) {
    const rows = sessions.filter(row => matches(row, filter));
    return { sort() { rows.sort((a, b) => b.completedAt - a.completedAt); return this; },
      limit(n) { rows.splice(n); return this; }, toArray: () => structuredClone(rows),
      async *[Symbol.asyncIterator]() { yield* structuredClone(rows); } };
  },
  async insertOne(session) {
    if (beforeNextInsert) {
      const wait = beforeNextInsert;
      beforeNextInsert = undefined;
      await wait();
    }
    if (sessions.some(s => matches(s, { userId: session.userId, module: session.module, status: 'active', startAfter: session.startAfter }))) {
      throw Object.assign(new Error('duplicate active start'), { code: 11000 });
    }
    sessions.push(structuredClone({ ...session, _id: randomUUID() }));
  },
  findOne(filter, options) { return structuredClone((options?.sort ? orderedActive(filter)[0] : sessions.find(row => matches(row, filter))) ?? null); },
  async updateOne(filter, update) {
    if (beforeNextWrite) {
      const pause = beforeNextWrite;
      beforeNextWrite = undefined;
      await pause();
    }
    const row = sessions.find((item) => matches(item, filter));
    if (!row) return { matchedCount: 0 };
    for (const [path, value] of Object.entries(update.$set)) {
      const [field, key] = path.split('.');
      if (key === undefined) row[field] = structuredClone(value);
      else (row[field] ??= {})[key] = value;
    }
    for (const [field, delta] of Object.entries(update.$inc ?? {})) row[field] = (row[field] ?? 0) + delta;
    for (const field of Object.keys(update.$unset ?? {})) delete row[field];
    if (update.$set.status === 'completed') completionWrites++;
    return { matchedCount: 1 };
  }
};
function orderedActive(filter) {
  return sessions.filter(row => matches(row, filter)).sort((a,b) => (b.recoveryOrder ?? 0) - (a.recoveryOrder ?? 0)
    || b.startedAt - a.startedAt || a.sessionId.localeCompare(b.sessionId));
}
const collections = {
  users: { findOne: (filter) => users.find((user) => matches(user, filter)) },
  prep_questions: {
    async bulkWrite() {},
    aggregate(pipeline) {
      assert.deepEqual(pipeline.slice(1), [{ $set: { serverNow: '$$NOW' } }]);
      return { toArray: () => questions.filter(q => matches(q, pipeline[0].$match)).map(q => ({ ...structuredClone(q), serverNow: databaseNow ?? new Date() })) };
    },
    distinct: (key, filter) => [...new Set(questions.filter(row => matches(row, filter)).map(row => row[key]))],
    countDocuments: filter => questions.filter(row => matches(row, filter)).length,
    find: (filter) => ({ toArray: () => structuredClone(questions.filter((question) => matches(question, filter))) })
  },
  prep_sessions: sessionCollection
};

before(async () => {
  mock.method(MongoClient.prototype, 'connect', async function () { return this; });
  mock.method(MongoClient.prototype, 'db', () => ({
    collection: (name) => ({ createIndex() {}, createIndexes() {}, ...collections[name] })
  }));
  process.env.MONGODB_URI = 'mongodb://unused.invalid:27017';
  process.env.AUTH_SECRET = randomUUID();
  for (const user of users) tokens[user._id] = await createSession({ ...user, id: user._id });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api`;
});

beforeEach(() => {
  sessions.length = 0;
  beforeNextWrite = undefined;
  beforeNextInsert = undefined;
  completionWrites = 0;
  databaseNow = null;
  questions = ['aptitude', 'interview'].flatMap((module) => ['first', 'second', 'third'].map((id, i) => ({
    _id: id + '-' + module, module, active: true, verificationStatus: 'verified', source: 'Test fixture',
    category: module === 'aptitude' ? 'Quantitative Aptitude' : 'Technical Interview',
    topic: (module === 'aptitude' ? ['Percentages', 'Averages', 'Time and Work'] : ['JavaScript', 'SQL', 'OOP'])[i],
    subtopic: 'Example', difficulty: 'Beginner', question: id + '?',
    type: 'mcq', options: ['A', 'B'], correctAnswer: 'A', explanation: 'Original ' + id
  })));
});

after(async () => {
  if (server) {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  mock.restoreAll();
});

async function api(path, body, { module = 'aptitude', user = 'owner', status = 200 } = {}) {
  const response = await fetch(base + (module === 'interview' ? '/interview-prep' : '/aptitude') + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + tokens[user], 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(6000)
  });
  const payload = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload));
  return payload.success ? payload.data : payload.error;
}

async function start(module = 'aptitude') {
  const session = await api('/sessions', { mode: 'mock', questionCount: 3 }, { module, status: 201 });
  assert.equal(session.questions.length, 3);
  assert.ok(session.questions.every((q) => !('correctAnswer' in q) && !('explanation' in q)));
  return '/sessions/' + session.id;
}

function edit(id, value, version) {
  return { answers: { [id]: value }, answerVersions: { [id]: version } };
}

// The first request reads its snapshot, then pauses at its write until the second has committed.
async function overlap(first, second) {
  const reached = Promise.withResolvers();
  const release = Promise.withResolvers();
  beforeNextWrite = () => { reached.resolve(); return release.promise; };
  const pending = first();
  try {
    await Promise.race([reached.promise, pending.then(() => assert.fail('First request did not reach its write'))]);
    const secondResult = await second();
    release.resolve();
    return [await pending, secondResult];
  } finally {
    release.resolve();
    await pending;
  }
}

const first = 'first-aptitude';
const second = 'second-aptitude';
const third = 'third-aptitude';

test('overlapping saves to different questions both survive authenticated retrieval', async () => {
  const path = await start();
  const [a, b] = await overlap(
    () => api(path + '/answers', edit(first, 'A', 1)),
    () => api(path + '/answers', edit(second, 'B', 1))
  );
  assert.deepEqual([a.saved, b.saved], [1, 1]);
  const retrieved = await api(path);
  assert.deepEqual(retrieved.answers, { [first]: 'A', [second]: 'B' });
  assert.deepEqual(retrieved.answerVersions, { [first]: 1, [second]: 1 });
  assert.equal(retrieved.status, 'active');
  assert.equal(retrieved.result, undefined);
  assert.ok(retrieved.questions.every((q) => !('correctAnswer' in q) && !('explanation' in q)));
});

test('same-question saves preserve the newest edit, identify stale writes and handle identical retries', async () => {
  const path = await start();
  const save = (value, version, status = 200) => api(path + '/answers', edit(first, value, version), { status });
  const [old, latest] = await overlap(() => save('A', 1), () => save('B', 2));
  assert.deepEqual(old, { saved: 0, stale: [first] });
  assert.deepEqual(latest, { saved: 1, stale: [] });
  assert.deepEqual(await save('B', 2), { saved: 0, stale: [] });
  assert.equal((await save('A', 2, 409)).code, 'PREPARATION_ANSWER_CONFLICT');
  const [newer, earlier] = await overlap(() => save('B', 4), () => save('A', 3));
  assert.deepEqual([newer.saved, earlier.saved], [1, 1]);
  assert.deepEqual((await api(path)).answers, { [first]: 'B' });
  assert.deepEqual((await api(path)).answerVersions, { [first]: 4 });
});

test('existing unversioned sessions allow first saves and retries, and require versions for ambiguous overwrites', async () => {
  const path = await start();
  delete sessions[0].answerVersions;
  delete sessions[0].answersRevision;
  const save = (answer, status = 200) => api(path + '/answers', { answers: { [first]: answer } }, { status });
  assert.equal((await save('A')).saved, 1);
  assert.equal((await save('A')).saved, 0);
  assert.equal((await save('B', 409)).code, 'PREPARATION_ANSWER_CONFLICT');
  await api(path + '/answers', edit(first, 'B', 1));
  await save('A', 409);
  assert.equal((await api(path + '/complete', {})).incorrect, 1);
});

test('grading uses the originally presented answer key, options, and explanation after a bank edit', async () => {
  const path = await start();
  Object.assign(questions.find((q) => q._id === first), { correctAnswer: 'C', options: ['B', 'C'], explanation: 'Revised' });
  await api(path + '/answers', edit(first, 'C', 1), { status: 400 });
  await api(path + '/answers', edit(first, 'A', 1));
  const result = await api(path + '/submit', {});
  const graded = result.results.find((q) => q.questionId === first);
  assert.equal(graded.isCorrect, true);
  assert.equal(graded.correctAnswer, 'A');
  assert.equal(graded.explanation, 'Original first');
});

test('an incomplete legacy snapshot cannot silently fall back to the current bank', async () => {
  const path = await start();
  delete sessions[0].questions.find((q) => q.id === first).correctAnswer;
  await api(path + '/answers', edit(first, 'A', 1));
  const error = await api(path + '/complete', {}, { status: 400 });
  assert.match(error.message, /original answer key/i);
  assert.equal((await api(path)).status, 'active');
  assert.equal(completionWrites, 0);
});

test('retirement leaves session interview feedback and completion tied to the original snapshot', async () => {
  const module = 'interview';
  const path = await start(module);
  const questionId = 'first-interview';
  Object.assign(questions.find((q) => q._id === questionId), { active: false, correctAnswer: 'B', explanation: 'Revised' });
  const input = { sessionId: path.split('/').at(-1), questionId, answer: 'A' };
  const feedback = await api('/evaluate-answer', input, { module });
  assert.equal(feedback.isCorrect, true);
  assert.equal(feedback.explanation, 'Original first');
  await api('/evaluate-answer', input, { module, user: 'other', status: 404 });
  await api('/evaluate-answer', { ...input, questionId: first }, { module, status: 400 });
  const result = await api(path + '/complete', edit(questionId, 'A', 1), { module });
  assert.equal(result.correct, 1);
  assert.equal(result.results.find((q) => q.questionId === questionId).explanation, feedback.explanation);
});

test('overlapping completions and later retries on both aliases return the single committed result', async () => {
  const path = await start();
  databaseNow = new Date(sessions[0].startedAt.getTime() + 17_000);
  const [loser, winner] = await overlap(
    () => api(path + '/submit', { ...edit(first, 'B', 2), elapsedSeconds: 30 }),
    () => api(path + '/complete', { ...edit(first, 'A', 1), elapsedSeconds: 10 })
  );
  assert.equal(winner.correct, 1);
  assert.equal(winner.elapsedSeconds, 17);
  assert.deepEqual(loser, winner);
  const stored = structuredClone(sessions[0]);
  assert.deepEqual(await api(path + '/complete', { elapsedSeconds: 20 }), winner);
  assert.deepEqual(await api(path + '/submit', {}), winner);
  assert.deepEqual((await api(path)).result, winner);
  assert.deepEqual(sessions[0], stored);
  assert.equal(completionWrites, 1);
});

test('session reads, saves, and completion enforce owner and module for active and completed sessions', async () => {
  for (const module of ['aptitude', 'interview']) {
    const path = await start(module);
    const wrongModule = module === 'aptitude' ? 'interview' : 'aptitude';
    for (const state of ['active', 'completed']) {
      if (state === 'completed') await api(path + '/complete', {}, { module });
      for (const denied of [{ module, user: 'other' }, { module: wrongModule }]) {
        for (const [suffix, input] of [['', undefined], ['/submit', {}], ['/complete', {}], ['/answers', { answers: {} }]]) {
          const err = await api(path + suffix, input, { ...denied, status: 404 });
          assert.equal(err.code, 'PREPARATION_SESSION_NOT_FOUND');
        }
      }
    }
  }
});

test('invalid answer batches leave both saved answers and session status untouched', async () => {
  const path = await start();
  for (const suffix of ['/answers', '/submit', '/complete']) {
    for (const invalid of [
      { answers: { [first]: 'A', [second]: 'outside options' } },
      { answers: { outside: 'A' } }, { answers: { [first]: null } },
      { answers: { [first]: 'x'.repeat(5001) } }, { answers: null }, { answers: [] },
      { answers: { [first]: 'B' }, answerVersions: { [second]: 2 } }, edit(first, 'B', 0)
    ]) {
      assert.equal((await api(path + suffix, invalid, { status: 400 })).code, 'INVALID_PREPARATION_REQUEST');
    }
  }
  assert.deepEqual((await api(path)).answers, {});
  assert.equal(completionWrites, 0);
});

test('completion preserves omitted answers, permits an explicit final edit, and counts blanks as unanswered', async () => {
  const path = await start();
  await api(path + '/answers', { answers: { [first]: 'A', [second]: 'B', [third]: 'A' } });
  const result = await api(path + '/submit', { answers: { [second]: 'A', [third]: '   ' } });
  assert.deepEqual([result.total, result.attempted, result.correct, result.incorrect, result.unattempted], [3, 2, 2, 0, 1]);
  assert.equal(result.results.find((q) => q.questionId === third).answer, null);
  assert.deepEqual((await api(path)).answers, { [first]: 'A', [second]: 'A', [third]: '' });
  const empty = await start();
  const unanswered = await api(empty + '/complete', {});
  assert.deepEqual([unanswered.attempted, unanswered.unattempted, unanswered.incorrect, unanswered.accuracy], [0, 3, 0, null]);
});

test('a previously stored invalid option must be corrected or cleared before completion', async () => {
  const path = await start();
  sessions[0].answers = { [first]: 'obsolete option', [second]: 'B' };
  await api(path + '/complete', {}, { status: 400 });
  assert.equal(completionWrites, 0);
  const result = await api(path + '/complete', { answers: { [first]: '' } });
  assert.deepEqual([result.attempted, result.incorrect, result.unattempted], [1, 1, 2]);
});

test('a save committed during grading is included and an older final answer cannot undo it', async () => {
  const path = await start();
  const [result] = await overlap(
    () => api(path + '/submit', edit(first, 'B', 1)),
    () => api(path + '/answers', { answers: { [first]: 'A', [second]: 'A' }, answerVersions: { [first]: 2, [second]: 1 } })
  );
  assert.equal(result.correct, 2);
  assert.equal(result.unattempted, 1);
  assert.deepEqual((await api(path)).answers, { [first]: 'A', [second]: 'A' });
});

test('an in-flight autosave cannot change a result after completion wins', async () => {
  const path = await start();
  const [late, result] = await overlap(
    () => api(path + '/answers', edit(first, 'B', 1), { status: 404 }),
    () => api(path + '/complete', edit(first, 'A', 2))
  );
  assert.equal(late.code, 'PREPARATION_SESSION_NOT_FOUND');
  const stored = await api(path);
  assert.deepEqual(stored.answers, { [first]: 'A' });
  assert.deepEqual(stored.result, result);
  assert.equal(completionWrites, 1);
});

test('descriptive interview responses count as attempted without adding to objective scoring', async () => {
  const module = 'interview';
  const id = 'second-interview';
  Object.assign(questions.find((q) => q._id === id), { type: 'descriptive', options: [], correctAnswer: 'Example' });
  const path = await start(module);
  await api(path + '/answers', edit(id, 'My response', 1), { module });
  const result = await api(path + '/complete', {}, { module });
  assert.deepEqual([result.attempted, result.scoredAttempts, result.accuracy], [1, 0, null]);
  assert.equal(result.results.find((q) => q.questionId === id).isCorrect, null);
});

const validFeedback = {
  technicalCorrectness: 'Discusses the required constraint.', completeness: 'Adds an example.', clarity: 'Clear sequence.',
  relevance: 'Addresses the question.', communication: 'Concise.', strengths: ['Concrete example'],
  weakAreas: ['Explain the trade-off'], suggestions: ['Compare the alternatives']
};

function stubGemini(context, respond) {
  const key = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'fixture';
  context.after(() => {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  });
  const realFetch = globalThis.fetch;
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    if (new URL(url).origin === new URL(base).origin) return realFetch(url, options);
    assert.equal(new URL(url).hostname, 'generativelanguage.googleapis.com');
    const value = await respond();
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }] });
  });
}

async function writtenInterview() {
  const module = 'interview';
  const questionId = 'first-interview';
  Object.assign(questions.find(q => q._id === questionId), { type: 'descriptive', options: [], correctAnswer: 'Reviewed approach' });
  const path = await start(module);
  const answer = 'A written explanation';
  await api(path + '/answers', edit(questionId, answer, 1), { module });
  const input = { sessionId: path.split('/').at(-1), questionId, answer, answerVersion: 1 };
  return { path, input, evaluate: (status = 200) => api('/evaluate-answer', input, { module, status }) };
}

test('invalid Gemini feedback and provider outages return clearly labelled, unscored practice guidance', async (context) => {
  const cases = [null, [], {}, { ...validFeedback, clarity: 5 }, { ...validFeedback, clarity: ' ' },
    { ...validFeedback, weakAreas: 'text' }, { ...validFeedback, strengths: [null] },
    { ...validFeedback, suggestions: [{ unsafe: 'nested' }] }, new Error('provider unavailable')];
  let output;
  stubGemini(context, () => { if (output instanceof Error) throw output; return output; });
  for (output of cases) {
    const { path, evaluate } = await writtenInterview();
    const evaluation = await evaluate();
    assert.equal(evaluation.source, 'Deterministic fallback');
    assert.equal(evaluation.isCorrect, null);
    assert.deepEqual(Object.keys(evaluation.feedback), ['suggestions']);
    assert.equal(evaluation.referenceAnswer, 'Reviewed approach');
    await api(path + '/complete', {}, { module: 'interview' });
  }
});

test('a revision is evaluated once, survives completion and owner retrieval, and excludes unexpected Gemini properties', async (context) => {
  const called = Promise.withResolvers();
  const release = Promise.withResolvers();
  let calls = 0;
  stubGemini(context, async () => {
    calls++;
    called.resolve();
    await release.promise;
    return { ...validFeedback, unexpected: { nested: true } };
  });
  const { path, input, evaluate } = await writtenInterview();
  const module = 'interview';
  const first = evaluate();
  try {
    await Promise.race([called.promise, first.then(() => assert.fail('No Gemini call'))]);
    assert.deepEqual((await api(path, undefined, { module })).pendingEvaluationIds, [input.questionId]);
    assert.equal((await evaluate(409)).code, 'INTERVIEW_EVALUATION_CONFLICT');
    await api(path + '/complete', { requireEvaluatedAnswers: true }, { module, status: 409 });
  } finally { release.resolve(); }
  const evaluated = await first;
  assert.deepEqual((await api(path, undefined, { module })).pendingEvaluationIds, []);
  assert.equal(evaluated.source, 'Gemini evaluation');
  assert.deepEqual(evaluated.feedback, validFeedback);
  assert.deepEqual(await evaluate(), evaluated);
  assert.equal(calls, 1);
  const result = await api(path + '/complete', { requireEvaluatedAnswers: true }, { module });
  const row = result.results.find(q => q.questionId === input.questionId);
  assert.equal(row.answer, input.answer);
  assert.deepEqual(row.evaluation, evaluated);
  assert.deepEqual((await api(path, undefined, { module })).result, result);
  assert.deepEqual(await api(path + '/submit', {}, { module }), result);
  assert.equal(sessions[0].evaluations, undefined);
  await api(path, undefined, { module, user: 'other', status: 404 });
});

test('a delayed evaluation cannot overwrite a newer saved revision or its completed review', async (context) => {
  const called = Promise.withResolvers();
  const release = Promise.withResolvers();
  let calls = 0;
  stubGemini(context, async () => {
    if (++calls === 1) { called.resolve(); await release.promise; }
    return { ...validFeedback, clarity: 'Latest draft' };
  });
  const { path, input, evaluate } = await writtenInterview();
  const module = 'interview';
  const pending = evaluate(409);
  try {
    await Promise.race([called.promise, pending.then(() => assert.fail('No Gemini call'))]);
    await api(path + '/answers', edit(input.questionId, 'Revised answer', 2), { module });
    await api(path + '/complete', { requireEvaluatedAnswers: true }, { module, status: 409 });
    const current = await api('/evaluate-answer', { ...input, answer: 'Revised answer', answerVersion: 2 }, { module });
    const result = await api(path + '/complete', { requireEvaluatedAnswers: true }, { module });
    assert.deepEqual(result.results.find(q => q.questionId === input.questionId).evaluation, current);
  } finally { release.resolve(); }
  assert.equal((await pending).code, 'INTERVIEW_EVALUATION_CONFLICT');
  assert.equal(sessions[0].evaluations, undefined);
  assert.equal(completionWrites, 1);
});

test('an MCQ edit invalidates its reviewed evaluation, including a change back to the same text', async () => {
  const module = 'interview';
  const path = await start(module);
  const questionId = 'first-interview';
  const input = { sessionId: path.split('/').at(-1), questionId, answer: 'B', answerVersion: 1 };
  await api(path + '/answers', edit(questionId, 'B', 1), { module });
  const old = await api('/evaluate-answer', input, { module });
  assert.equal(old.source, 'Reviewed answer key');
  assert.equal(old.isCorrect, false);
  await api(path + '/answers', edit(questionId, 'A', 2), { module });
  await api(path + '/complete', { requireEvaluatedAnswers: true }, { module, status: 409 });
  await api(path + '/answers', edit(questionId, 'B', 3), { module });
  await api(path + '/complete', { requireEvaluatedAnswers: true }, { module, status: 409 });
  await api('/evaluate-answer', { ...input, answerVersion: 3 }, { module });
  await api(path + '/complete', { ...edit(questionId, 'A', 2), requireEvaluatedAnswers: true }, { module, status: 409 });
  const result = await api(path + '/complete', { ...edit(questionId, 'B', 3), requireEvaluatedAnswers: true }, { module });
  assert.equal(result.incorrect, 1);
  assert.equal(result.results.find(q => q.questionId === questionId).evaluation.isCorrect, false);
});

async function createMode(mode, module = 'aptitude') {
  const session = await api('/sessions', { mode, durationSeconds: 60, questionCount: 3 }, { module, status: 201 });
  return { session, path: '/sessions/' + session.id };
}

function advance(session, milliseconds) {
  databaseNow = new Date(Date.parse(session.startedAt) + milliseconds);
}

if (process.env.PLACEX_PREP_BROWSER === '1') {
  test('Chrome recovers both modules across full reloads and keeps results through independent API failures', async context => {
    for (const q of questions.filter(q => q.module === 'interview')) {
      Object.assign(q, { type: 'descriptive', options: [], correctAnswer: 'Reviewed approach' });
    }
    stubGemini(context, () => validFeedback);
    const { runRecoveryBrowser } = await import('./preparationRecovery.browser.js');
    await runRecoveryBrowser({ base, token: tokens.owner, advanceClock(expire) {
      const session = sessions.find(s => s.module === 'aptitude' && s.status === 'active');
      databaseNow = new Date(expire ? session.deadlineAt.getTime() + 1000 : session.startedAt.getTime() + 60_000);
    } });
    assert.equal(sessions.length, 4);
    assert.equal(completionWrites, 4);
  });
}

test('a timed session keeps its deadline across retrieval, closes at the boundary, and grades saved answers only', async () => {
  const { session, path } = await createMode('timed');
  assert.equal(Date.parse(session.deadlineAt) - Date.parse(session.startedAt), 60_000);
  advance(session, 59_999);
  const restored = await api(path);
  assert.equal(restored.status, 'active');
  assert.equal(restored.deadlineAt, session.deadlineAt);
  await api(path + '/answers', edit(first, 'A', 1));
  advance(session, 60_000);
  assert.equal((await api(path)).status, 'expired');
  const late = await api(path + '/answers', edit(first, 'B', 2), { status: 409 });
  assert.equal(late.code, 'PREPARATION_SESSION_EXPIRED');
  advance(session, 600_000);
  const completed = await api(path + '/submit', { answers: { [first]: 'B', [second]: 'B' }, elapsedSeconds: 1 });
  assert.equal(completed.completionReason, 'expired');
  assert.deepEqual([completed.correct, completed.incorrect, completed.unattempted, completed.elapsedSeconds], [1, 0, 2, 60]);
  assert.deepEqual((await api(path)).answers, { [first]: 'A' });
  assert.deepEqual(await api(path + '/complete', {}), completed);
  assert.equal((await api(path + '/answers', edit(first, 'B', 5), { status: 409 })).code, 'PREPARATION_SESSION_EXPIRED');
  assert.equal((await api('/history')).items[0].completedAt, session.deadlineAt);
});

test('autosave and final submission that cross the deadline during their conditional write cannot change answers', async () => {
  for (const action of ['answers', 'submit']) {
    const { session, path } = await createMode('mock');
    advance(session, 59_000);
    beforeNextWrite = async () => advance(session, 60_001);
    const response = await api(path + '/' + action, edit(first, 'A', 1), { status: action === 'answers' ? 409 : 200 });
    if (action === 'submit') assert.equal(response.completionReason, 'expired');
    assert.deepEqual((await api(path)).answers, {});
    if (action === 'answers') await api(path + '/complete', {});
  }
});

test('completion, history and performance agree on scoring, actual elapsed time and duration per attempt', async () => {
  const { session, path } = await createMode('topic');
  assert.equal(session.deadlineAt, null);
  advance(session, 130_000);
  const result = await api(path + '/submit', { answers: { [first]: 'A', [second]: 'B', [third]: ' ' }, elapsedSeconds: 900 });
  assert.deepEqual([result.correct, result.incorrect, result.unattempted, result.accuracy, result.averageTimePerQuestion], [1, 1, 1, 50, 65]);
  const blank = result.results.find(q => q.questionId === third);
  assert.deepEqual([blank.question, blank.answer, blank.isCorrect, blank.correctAnswer, blank.explanation], ['third?', null, null, 'A', 'Original third']);
  const { path: empty, session: timed } = await createMode('timed');
  advance(timed, 30_000);
  const emptyResult = await api(empty + '/complete', { answers: { [first]: '  ' } });
  assert.deepEqual([emptyResult.accuracy, emptyResult.incorrect, emptyResult.averageTimePerQuestion], [null, 0, null]);
  const { path: incomplete } = await createMode('mock');
  await api(incomplete + '/answers', edit(third, 'A', 1));
  const dash = await api('/dashboard');
  assert.deepEqual(await api('/performance'), dash);
  assert.deepEqual([dash.mockTestsCompleted, dash.practiceSessionsCompleted, dash.timedTestsCompleted], [0, 1, 1]);
  assert.deepEqual([dash.totalQuestionsAttempted, dash.accuracy, dash.overallProgress, dash.averageTimePerQuestion], [2, 50, 67, 65]);
  assert.deepEqual(dash.recommendedTopics, []);
  const history = (await api('/history')).items;
  assert.deepEqual(dash.recentActivity, history);
  assert.deepEqual(history.map(h => [h.elapsedSeconds, h.averageTimePerQuestion]).sort((a,b) => a[0]-b[0]), [[30, null], [130, 65]]);
});

test('weak topics need at least three scored attempts below 70 percent and repeated questions count once toward coverage', async () => {
  questions.filter(q => q.module === 'aptitude').forEach(q => { q.topic = 'Ratio and Proportion'; });
  const firstRun = await createMode('mock');
  await api(firstRun.path + '/submit', {});
  assert.deepEqual((await api('/dashboard')).recommendedTopics, []);
  const secondRun = await createMode('mock');
  const partial = await api(secondRun.path + '/submit', { answers: { [first]: 'B', [second]: 'B' } });
  assert.deepEqual(partial.weakTopics, []);
  assert.deepEqual((await api('/dashboard')).recommendedTopics, []);
  const thirdRun = await createMode('topic');
  await api(thirdRun.path + '/submit', edit(first, 'A', 1));
  const dash = await api('/dashboard');
  assert.deepEqual(dash.recommendedTopics, ['Ratio and Proportion']);
  assert.equal(dash.overallProgress, 67);
  assert.equal(dash.mockTestsCompleted, 2);
  const fourthRun = await createMode('topic');
  const weak = await api(fourthRun.path + '/submit', { answers: { [first]: 'B', [second]: 'B', [third]: 'A' } });
  assert.deepEqual(weak.weakTopics, ['Ratio and Proportion']);
  questions.find(q => q._id === third).active = false;
  assert.equal((await api('/dashboard')).overallProgress, 100);
});

test('interview duration spans retrieval and navigation, has no deadline and ignores client timing', async () => {
  const module = 'interview';
  const { session, path } = await createMode('mock', module);
  assert.equal(session.deadlineAt, null);
  advance(session, 310_000);
  await api(path + '/answers', edit('first-interview', 'A', 1), { module });
  assert.equal((await api(path, undefined, { module })).startedAt, session.startedAt);
  advance(session, 1_234_999);
  const result = await api(path + '/submit', { elapsedSeconds: 900 }, { module });
  assert.equal(result.elapsedSeconds, 1234);
  assert.equal(result.averageTimePerQuestion, 1234);
  assert.equal((await api('/performance', undefined, { module })).averageTimePerQuestion, 1234);
});

test('historical deadlines, result prompts, blank scores and recorded duration are corrected on read without rewriting records', async () => {
  const { session, path } = await createMode('timed');
  delete sessions[0].deadlineAt;
  advance(session, 61_000);
  assert.equal((await api(path)).status, 'expired');
  await api(path + '/submit', {});
  delete sessions[0].completionReason;
  sessions[0].analytics.elapsedSeconds = 900;
  sessions[0].results.forEach(row => { delete row.question; row.isCorrect = false; });
  const original = structuredClone(sessions[0]);
  const result = (await api(path)).result;
  assert.equal(result.elapsedSeconds, 60);
  assert.equal(result.accuracy, null);
  assert.ok(result.results.every(row => row.question && row.isCorrect === null));
  assert.deepEqual(sessions[0], original);
  delete sessions[0].startedAt;
  assert.equal((await api('/history')).items[0].elapsedSeconds, null);
  assert.equal((await api('/dashboard')).averageTimePerQuestion, null);
});

test('summary-only history keeps recorded counts and measured duration without inventing question coverage', async () => {
  const { session, path } = await createMode('timed');
  const historical = sessions[0];
  Object.assign(historical, { status: 'completed', completedAt: new Date(Date.parse(session.startedAt) + 75_000),
    analytics: { total: 3, attempted: 2, correct: 1, incorrect: 1, elapsedSeconds: 2 } });
  delete historical.questions;
  delete historical.deadlineAt;
  const expected = structuredClone(historical);
  const result = (await api(path)).result;
  assert.deepEqual([result.total, result.elapsedSeconds, result.accuracy, result.unattempted], [3, 75, 50, 1]);
  assert.deepEqual(result.results, []);
  assert.equal((await api('/performance')).overallProgress, 0);
  assert.equal((await api('/history')).items[0].averageTimePerQuestion, 38);
  assert.deepEqual(historical, expected);
});

test('student lists, counts, previews and new sessions use the same eligible pool', async () => {
  const module = 'interview';
  const active = questions.filter(q => q.module === module);
  active[1].verificationStatus = 'unverified';
  active[2].active = false;
  questions.push({ ...active[0], _id: 'bad-key', question: 'Other question?', correctAnswer: 'C' });
  const list = await api('/questions?page=1&limit=1', undefined, { module });
  assert.deepEqual(list.questions.map(q => q.id), [active[0]._id]);
  assert.equal(list.pagination.total, 1);
  assert.ok(!('correctAnswer' in list.questions[0]) && !('explanation' in list.questions[0]));
  const topics = await api('/topics', undefined, { module });
  assert.deepEqual(topics.availability, [{ category: 'Technical Interview', topic: 'JavaScript', difficulty: 'Beginner', count: 1 }]);
  assert.equal((await api('/dashboard', undefined, { module })).availableQuestions, 1);
  assert.equal((await api('/sessions', { questionCount: 1 }, { module, status: 201 })).questions[0].id, active[0]._id);
  for (const questionId of [active[1]._id, active[2]._id, 'bad-key']) {
    await api('/evaluate-answer', { questionId, answer: 'A' }, { module, status: 400 });
  }
});

test('recovery discovers only the owner and module, and restores position, answers, and the original deadline', async () => {
  assert.deepEqual((await api('/sessions/active')).items, []);
  const { path, session } = await createMode('timed');
  const interview = await start('interview');
  await api(path + '/answers', edit(first, 'B', 1));
  await api(path + '/position', { currentQuestionIndex: 2 });
  assert.equal((await api(path + '/position', { previousIndex: 0, currentQuestionIndex: 1 }, { status: 409 })).code, 'PREPARATION_POSITION_CONFLICT');
  await api(path + '/position', { currentQuestionIndex: 3 }, { status: 400 });
  assert.deepEqual((await api('/sessions/active')).items.map(s => s.id), [session.id]);
  assert.deepEqual((await api('/sessions/active', undefined, { module: 'interview' })).items.map(s => '/sessions/' + s.id), [interview]);
  assert.deepEqual((await api('/sessions/active', undefined, { user: 'other' })).items, []);
  for (const scope of [{ user: 'other' }, { module: 'interview' }]) {
    await api(path, undefined, { ...scope, status: 404 });
    await api(path + '/position', { currentQuestionIndex: 0 }, { ...scope, status: 404 });
  }
  const restored = await api(path);
  assert.deepEqual([restored.currentQuestionIndex, restored.answers, restored.deadlineAt], [2, { [first]: 'B' }, session.deadlineAt]);
  advance(session, 65_000);
  assert.equal((await api('/sessions/active')).items[0].status, 'expired');
  await api(path + '/position', { currentQuestionIndex: 0 }, { status: 409 });
  const result = await api(path + '/submit', {});
  assert.equal(result.completionReason, 'expired');
  assert.deepEqual((await api(path)).result, result);
  assert.deepEqual((await api('/sessions/active')).items, []);
});

test('overlapping initial and confirmed new starts create one session per choice and preserve earlier saved work', async () => {
  const create = async (afterSessionId, status) => api('/sessions', { questionCount: 1, afterSessionId }, { status });
  async function racingStarts(after) {
    const entered = Promise.withResolvers(), release = Promise.withResolvers();
    beforeNextInsert = () => { entered.resolve(); return release.promise; };
    const delayed = create(after, 409);
    try { await entered.promise; return await create(after, 201); }
    finally { release.resolve(); assert.equal((await delayed).code, 'PREPARATION_ACTIVE_SESSION'); }
  }
  const original = await racingStarts();
  await api('/sessions/' + original.id + '/answers', edit(original.questions[0].id, 'A', 1));
  await create(undefined, 409);
  const secondRun = await racingStarts(original.id);
  await create(original.id, 409);
  assert.deepEqual((await api('/sessions/active')).items.map(s => s.id), [secondRun.id, original.id]);
  assert.equal((await api('/sessions/' + original.id)).answers[original.questions[0].id], 'A');
});

test('reopening an interview returns its exact cursor and reviewed answer even when another question is unanswered', async () => {
  const module = 'interview';
  const { path, session } = await createMode('mock', module);
  const id = session.questions[1].id;
  await api(path + '/position', { currentQuestionIndex: 1 }, { module });
  await api(path + '/answers', edit(id, 'B', 2), { module });
  const feedback = await api('/evaluate-answer', { sessionId: session.id, questionId: id, answer: 'B', answerVersion: 2 }, { module });
  const restored = await api(path, undefined, { module });
  assert.equal(restored.currentQuestionIndex, 1);
  assert.deepEqual(restored.evaluations[id], feedback);
  const result = await api(path + '/submit', { requireEvaluatedAnswers: true }, { module });
  assert.deepEqual((await api(path, undefined, { module })).result, result);
  assert.deepEqual((await api('/sessions/active', undefined, { module })).items, []);
});

test('unsupported selections and oversized or invalid counts never create a shorter session', async () => {
  const module = 'interview';
  for (const config of [{ category: 'HR Interview', topic: 'JavaScript' }, { category: 'Verbal Ability' },
    { topic: 'Unknown' }, { difficulty: 'Expert' }, { topic: { invalid: true } },
    ...[0, -1, 2.5, 41, '1', null].map(questionCount => ({ questionCount }))]) {
    await api('/sessions', { questionCount: 1, ...config }, { module, status: 400 });
  }
  for (const [config, available] of [[{ topic: 'JavaScript', questionCount: 2 }, 1],
    [{ difficulty: 'Advanced', questionCount: 1 }, 0]]) {
    const error = await api('/sessions', config, { module, status: 409 });
    assert.equal(error.code, 'PREPARATION_SIZE_UNAVAILABLE');
    assert.ok(error.message.includes('Available for this selection: ' + available));
  }
  await api('/questions?category=HR%20Interview&topic=JavaScript', undefined, { module, status: 400 });
  assert.equal(sessions.length, 0);
  const accepted = await api('/sessions', { questionCount: 2 }, { module, status: 201 });
  assert.equal(new Set(accepted.questions.map(q => q.id)).size, 2);
});

test('empty banks have zero counts and no student session can be started', async () => {
  questions = [];
  for (const module of ['aptitude', 'interview']) {
    assert.deepEqual((await api('/topics', undefined, { module })).availability, []);
    assert.equal((await api('/dashboard', undefined, { module })).availableQuestions, 0);
    assert.deepEqual((await api('/questions', undefined, { module })).questions, []);
    await api('/sessions', { questionCount: 1 }, { module, status: 409 });
  }
  assert.equal(sessions.length, 0);
});

test('a known old bank row supplies corrected lessons to new sessions while original sessions still grade their original key', async () => {
  const module = 'interview';
  const { id, ...fields } = PREPARATION_QUESTION_BANK.find(q => q.id === 'int-js-1');
  const old = { ...fields, question: 'Which value is returned by Array.map by default?',
    options: ['The original array', 'A new array', 'A boolean', 'A single value'], correctAnswer: 'A new array',
    explanation: 'Array.map creates a new array containing the results of applying a callback to every element.' };
  questions = [{ _id: id, ...old }];
  sessions.push({ sessionId: 'old-js-session', userId: 'owner', module, status: 'active', startedAt: new Date(),
    mode: 'mock', answers: {}, questions: [{ ...structuredClone(old), id }] });
  const original = structuredClone(sessions[0]);
  const fresh = await api('/sessions', { questionCount: 1, afterSessionId: 'old-js-session' }, { module, status: 201 });
  assert.equal(fresh.questions[0].question, fields.question);
  assert.deepEqual((await api('/questions', undefined, { module })).questions[0].options, fields.options);
  assert.deepEqual(sessions[0], original);
  assert.equal(questions[0].correctAnswer, 'A new array');
  const before = await api('/sessions/old-js-session/complete', { answers: { [id]: 'A new array' } }, { module });
  assert.equal(before.results[0].question, old.question);
  assert.equal(before.correct, 1);
  const after = await api('/sessions/' + fresh.id + '/complete', { answers: { [id]: '[2, 4]' } }, { module });
  assert.equal(after.correct, 1);
  questions[0].explanation = 'A locally reviewed explanation.';
  assert.equal((await api('/questions', undefined, { module })).questions[0].question, old.question);
});
