import { randomUUID } from 'node:crypto';
import { getPrepQuestionsCollection, getPrepSessionsCollection } from './database.js';
import { PREPARATION_QUESTION_BANK } from './preparationQuestionBank.js';
import { bankAvailability, categoriesFor, difficultyLevels, eligibleBankRows, supportedFilters, validateSeedBank } from './preparationQuestionEligibility.js';
import { deadlineFor, elapsedTime, historyItem, recordedSummary, summarizeDashboard, summarizeResults, weakTopics } from './preparationAnalytics.js';
import { assessInterviewAnswer } from './interviewFeedback.js';

let seedPromise;

function queryError(message) {
  const error = new Error(message);
  error.code = 'INVALID_PREPARATION_REQUEST';
  error.statusCode = 400;
  return error;
}

function ownershipError() {
  const error = new Error('Practice session not found.');
  error.code = 'PREPARATION_SESSION_NOT_FOUND';
  error.statusCode = 404;
  return error;
}

function publicQuestion(question) {
  return {
    id: question._id ?? question.id,
    category: question.category,
    topic: question.topic,
    subtopic: question.subtopic,
    type: question.type,
    difficulty: question.difficulty,
    question: question.question,
    options: question.options || [],
    supportingData: question.supportingData || null,
    discussionGuidance: question.discussionGuidance || null,
    source: question.source,
    verificationStatus: question.verificationStatus
  };
}

async function seedReviewedQuestions(collection) {
  if (!PREPARATION_QUESTION_BANK.length) return;
  if (!seedPromise) {
    validateSeedBank(PREPARATION_QUESTION_BANK);
    seedPromise = collection.bulkWrite(PREPARATION_QUESTION_BANK.map((question) => {
      const { id, ...fields } = question;
      return {
        updateOne: {
          filter: { _id: id },
          update: { $setOnInsert: { ...fields, createdAt: new Date(), updatedAt: new Date() } },
          upsert: true
        }
      };
    }), { ordered: false }).catch((error) => {
      seedPromise = undefined;
      throw error;
    });
  }
  await seedPromise;
}

async function questionCollection() {
  const collection = await getPrepQuestionsCollection();
  await seedReviewedQuestions(collection);
  return collection;
}

async function studentBank(module) {
  const collection = await questionCollection();
  const rows = await collection.aggregate([
    { $match: { module, active: true, verificationStatus: 'verified' } },
    { $set: { serverNow: '$$NOW' } }
  ]).toArray();
  return eligibleBankRows(rows);
}

function matchingQuestions(questions, module, { category, topic, difficulty }) {
  for (const value of [category, topic, difficulty]) {
    if (value !== undefined && (typeof value !== 'string' || value !== value.trim())) throw queryError('Invalid preparation filter.');
  }
  if (!supportedFilters(module, category, topic)) throw queryError('This category and topic combination is unsupported.');
  if (difficulty && !difficultyLevels.includes(difficulty)) throw queryError('Unsupported preparation difficulty.');
  return questions.filter(q => (!category || category === q.category) && (!topic || topic === q.topic) && (!difficulty || difficulty === q.difficulty));
}

export async function listPreparationTopics(module) {
  const questions = await studentBank(module);
  return { categories: [...new Set(questions.map(q => q.category))].sort(), topics: [...new Set(questions.map(q => q.topic))].sort(),
    availability: bankAvailability(questions) };
}

export async function listPreparationQuestions(module, filters = {}) {
  const questions = matchingQuestions(await studentBank(module), module, filters)
    .sort((a, b) => a.category.localeCompare(b.category) || a.topic.localeCompare(b.topic) || a._id.localeCompare(b._id));
  const { page = 1, limit = 20 } = filters;
  return { questions: questions.slice((page - 1) * limit, page * limit).map(publicQuestion), pagination: { page, limit, total: questions.length } };
}

// Stream only the fields needed for counting attempts, including for pre-timing records.
function completedSessions(collection, userId, module) {
  const projection = { sessionId: 1, module: 1, title: 1, mode: 1, completedAt: 1, startedAt: 1,
    analytics: 1, completionReason: 1, 'results.questionId': 1,
    'results.answer': 1, 'results.isCorrect': 1, 'results.topic': 1 };
  return collection.find({ userId, module, status: 'completed' }, { projection }).sort({ completedAt: -1 });
}

export async function getPreparationDashboard(userId, module) {
  const [questions, sessions] = await Promise.all([studentBank(module), getPrepSessionsCollection()]);
  const categoryCounts = Object.fromEntries(categoriesFor(module).map(category => [category, 0]));
  const topics = new Set();
  for (const q of questions) { categoryCounts[q.category]++; topics.add(q.topic); }
  const ids = new Set(questions.map(q => q._id));
  const summary = await summarizeDashboard(completedSessions(sessions, userId, module), ids);
  return { ...summary, availableQuestions: ids.size, topicCount: topics.size, categoryCounts,
    recommendedTopics: summary.recommendedTopics.filter(topic => topics.has(topic)) };
}

function randomSample(items, count) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy.slice(0, count);
}

export async function createPreparationSession(userId, module, input) {
  const { mode = 'topic', difficulty, questionCount: count = 10 } = input;
  if (!['topic', 'timed', 'mock', 'mixed'].includes(mode)) throw queryError('Unsupported preparation mode.');
  if (!Number.isInteger(count) || count < 1 || count > 40) throw queryError('Choose a whole number of questions from 1 to 40.');
  const candidates = matchingQuestions(await studentBank(module), module, input);
  if (count > candidates.length) {
    const error = queryError(`Requested ${count} questions. Available for this selection: ${candidates.length}. Choose a supported size or change the filters.`);
    error.code = 'PREPARATION_SIZE_UNAVAILABLE';
    error.statusCode = 409;
    throw error;
  }
  const questions = randomSample(candidates, count);
  const sessions = await getPrepSessionsCollection();
  const active = await sessions.findOne({ userId, module, status: 'active' }, {
    sort: recoverySort, projection: { sessionId: 1, recoveryOrder: 1 }
  });
  if ((input.afterSessionId ?? null) !== (active?.sessionId ?? null)) throw activeSessionConflict();
  const sessionId = randomUUID();
  const session = {
    sessionId,
    userId,
    module,
    mode,
    title: input.title || ({ mock: 'Full preparation mock test', timed: 'Timed practice', mixed: 'Mixed practice', topic: 'Topic practice' })[mode],
    difficulty: difficulty || 'Mixed',
    durationSeconds: module === 'aptitude' && ['timed', 'mock'].includes(mode)
      ? Math.max(60, Math.min(7200, Math.floor(Number(input.durationSeconds)) || 900)) : null,
    status: 'active',
    currentQuestionIndex: 0,
    startAfter: active?.sessionId ?? '',
    recoveryOrder: (active?.recoveryOrder ?? 0) + 1,
    answers: {},
    answerVersions: {},
    answersRevision: 0,
    markedForReview: [],
    startedAt: questions[0].serverNow,
    completedAt: null,
    questions: questions.map((question) => ({
      ...publicQuestion(question),
      correctAnswer: question.correctAnswer,
      explanation: question.explanation
    }))
  };
  session.deadlineAt = deadlineFor(session);
  try { await sessions.insertOne(session); }
  catch (error) {
    if (error.code === 11000) throw activeSessionConflict();
    throw error;
  }
  return publicSession(await readWithClock(sessions, { sessionId, userId, module }));
}

const recoverySort = { recoveryOrder: -1, startedAt: -1, sessionId: 1 };

function activeSessionConflict() {
  const error = queryError('Your list of active sessions changed. Review it before starting another session.');
  error.statusCode = 409;
  error.code = 'PREPARATION_ACTIVE_SESSION';
  return error;
}

export async function listActivePreparationSessions(userId, module) {
  const sessions = await getPrepSessionsCollection();
  const rows = await sessions.aggregate([
    { $match: { userId, module, status: 'active' } }, { $sort: recoverySort },
    { $project: { _id: 0, id: '$sessionId', mode: 1, startedAt: 1, module: 1, durationSeconds: 1, deadlineAt: 1,
      serverNow: '$$NOW', questionCount: { $size: { $ifNull: ['$questions', []] } } } }
  ]).toArray();
  return rows.map(row => ({
    id: row.id, mode: row.mode, startedAt: row.startedAt, questionCount: row.questionCount,
    status: hasExpired(row) ? 'expired' : 'active'
  }));
}

export async function savePreparationPosition(userId, module, sessionId, index, previousIndex) {
  const sessions = await getPrepSessionsCollection();
  const scope = { userId, module, sessionId, status: 'active' };
  const session = await readWithClock(sessions, scope);
  if (![index, ...(previousIndex === undefined ? [] : [previousIndex])].every(value =>
    Number.isInteger(value) && value >= 0 && value < session.questions.length)) throw queryError('Invalid question position.');
  if (hasExpired(session)) throw expiredError();
  if (session.currentQuestionIndex === index) return { currentQuestionIndex: index };
  if (previousIndex === undefined || session.currentQuestionIndex == null || session.currentQuestionIndex === previousIndex) {
    const guard = { currentQuestionIndex: session.currentQuestionIndex === undefined ? { $exists: false } : session.currentQuestionIndex };
    const updated = await sessions.updateOne({ ...scope, ...guard, ...deadlineGuard(session) }, { $set: { currentQuestionIndex: index } });
    if (updated.matchedCount) return { currentQuestionIndex: index };
    const latest = await readWithClock(sessions, scope);
    if (hasExpired(latest)) throw expiredError();
    if (latest.currentQuestionIndex === index) return { currentQuestionIndex: index };
  }
  const error = queryError('The saved position changed in another tab. Reopen this session to continue from it.');
  error.code = 'PREPARATION_POSITION_CONFLICT';
  error.statusCode = 409;
  throw error;
}

function publicSession(session) {
  const deadlineAt = deadlineFor(session);
  return { id: session.sessionId, mode: session.mode, durationSeconds: deadlineAt ? session.durationSeconds : null, startedAt: session.startedAt,
    deadlineAt, serverNow: session.serverNow, questions: (session.questions ?? []).map(publicQuestion) };
}

async function findSession(collection, filter) {
  const session = await collection.findOne(filter);
  if (!session) throw ownershipError();
  return session;
}

// Read the same Mongo clock used by the conditional write. A queued write can cross the deadline.
async function readWithClock(collection, scope) {
  const session = await collection.aggregate([{ $match: scope }, { $limit: 1 }, { $set: { serverNow: '$$NOW' } }]).next();
  if (!session) throw ownershipError();
  return session;
}

function deadlineGuard(session) {
  const deadline = deadlineFor(session);
  return deadline ? { $expr: { $lt: ['$$NOW', { $literal: deadline }] } } : {};
}

function hasExpired(session) {
  const deadline = deadlineFor(session);
  return deadline !== null && session.serverNow >= deadline;
}

function expiredError() {
  const error = new Error('Time is up. Only answers saved before the deadline can be graded.');
  error.code = 'PREPARATION_SESSION_EXPIRED';
  error.statusCode = 409;
  return error;
}

export async function getPreparationSession(userId, module, sessionId) {
  const session = await readWithClock(await getPrepSessionsCollection(), { userId, module, sessionId });
  const reviews = Object.entries(session.evaluations ?? {}).filter(([id, entry]) =>
    entry && entry.version === session.answerVersions?.[id] && entry.answer === session.answers?.[id]);
  return {
    ...publicSession(session), status: session.status === 'active' && hasExpired(session) ? 'expired' : session.status, answers: session.answers || {}, answerVersions: session.answerVersions || {},
    currentQuestionIndex: session.currentQuestionIndex ?? null,
    ...(module === 'interview' && session.status === 'active' && {
      evaluations: Object.fromEntries(reviews.filter(([, entry]) => entry.result).map(([id, entry]) => [id, entry.result])),
      pendingEvaluationIds: reviews.filter(([, entry]) => !entry.result && entry.expiresAt > session.serverNow).map(([id]) => id)
    }),
    ...(session.status === 'completed' && { result: completionResult(session) })
  };
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validatedAnswer(question, raw) {
  if (typeof raw !== 'string' || raw.length > 5000) throw queryError('Answers must be text of at most 5000 characters.');
  const answer = raw.trim();
  if (answer && question.type === 'mcq' && !question.options?.includes(answer)) {
    throw queryError(`Answer for ${question.id} must be one of the options presented in this session.`);
  }
  return answer;
}

function validatedAnswers(questions, answers) {
  if (!isRecord(answers)) throw queryError('Answers must be an object keyed by question ID.');
  const byId = new Map(questions.map((question) => [question.id, question]));
  return Object.fromEntries(Object.entries(answers).map(([id, raw]) => {
    const question = byId.get(id);
    if (!question || id.includes('.') || id.startsWith('$') || id.includes('\0') || Object.hasOwn(Object.prototype, id)) {
      throw queryError('Answer question ID must belong to this session and be a valid answer key.');
    }
    return [id, validatedAnswer(question, raw)];
  }));
}

function versionConflict(id) {
  const error = new Error(`A different answer is already saved for ${id}. Retrieve the session and use a newer answer version.`);
  error.statusCode = 409;
  error.code = 'PREPARATION_ANSWER_CONFLICT';
  return error;
}

function answerChanges(session, supplied, versions, completing) {
  const answers = validatedAnswers(session.questions, supplied);
  if (versions !== undefined && (!isRecord(versions) || Object.keys(versions).length !== Object.keys(answers).length ||
    Object.keys(answers).some((id) => !Object.hasOwn(versions, id) || !Number.isSafeInteger(versions[id]) || versions[id] < 1))) {
    throw queryError('Provide one positive integer answer version per submitted question.');
  }
  const fields = {};
  const accepted = {};
  const stale = [];
  for (const [id, answer] of Object.entries(answers)) {
    const storedVersion = session.answerVersions?.[id] ?? 0;
    const version = versions?.[id];
    if (version !== undefined && version < storedVersion) {
      stale.push(id);
      continue;
    }
    // An unversioned final submission explicitly chooses the final answer. An unversioned
    // autosave has no ordering information and can only fill an empty slot or replay its value.
    const previous = session.answers?.[id];
    if (version === storedVersion || (version === undefined && !completing && previous !== undefined)) {
      if (previous !== answer) throw versionConflict(id);
      continue;
    }
    accepted[id] = answer;
    fields[`answers.${id}`] = answer;
    if (version !== undefined) fields[`answerVersions.${id}`] = version;
  }
  return { fields, accepted, stale };
}

// Older sessions have no revision until their first successful write.
function activeRevision(session) {
  const { userId, module, sessionId, answersRevision } = session;
  return { userId, module, sessionId, status: 'active', answersRevision: answersRevision ?? { $exists: false } };
}

export async function savePreparationAnswers(userId, module, sessionId, input) {
  const collection = await getPrepSessionsCollection();
  for (;;) {
    const session = await readWithClock(collection, { userId, module, sessionId });
    if (session.completionReason === 'expired') throw expiredError();
    if (session.status !== 'active') throw ownershipError();
    if (hasExpired(session)) throw expiredError();
    const { fields, accepted, stale } = answerChanges(session, input.answers, input.answerVersions, false);
    const saved = Object.keys(accepted).length;
    if (!saved) return { saved, stale };
    const update = await collection.updateOne({ ...activeRevision(session), ...deadlineGuard(session) }, {
      $set: { ...fields, updatedAt: new Date() }, $inc: { answersRevision: 1 }
    });
    if (update.matchedCount) return { saved, stale };
  }
}

export async function getPreparationHistory(userId, module) {
  const collection = await getPrepSessionsCollection();
  const sessions = await completedSessions(collection, userId, module).limit(100).toArray();
  return sessions.map(session => historyItem(session));
}

function gradeSession(session, answers, elapsedSeconds) {
  const results = session.questions.map((question) => {
    const answer = answers[question.id];
    const answered = Boolean(answer);
    const isScored = question.type === 'mcq';
    if (isScored && !question.options?.includes(question.correctAnswer)) {
      throw queryError('The original answer key is unavailable for a question in this session.');
    }
    const isCorrect = isScored && answered ? question.correctAnswer === answer : null;
    return {
      questionId: question.id,
      question: question.question,
      answer: answered ? answer : null,
      correctAnswer: question.correctAnswer,
      isCorrect,
      explanation: question.explanation || '',
      topic: question.topic
    };
  });
  return { analytics: summarizeResults(results, elapsedSeconds), results };
}

function completionResult(session) {
  const { sessionId, completionReason = 'submitted' } = session;
  const questions = new Map((session.questions ?? []).map(q => [q.id, q.question]));
  const results = (session.results ?? []).map(row => ({ ...row, question: row.question ?? questions.get(row.questionId),
    isCorrect: row.answer?.trim() ? row.isCorrect : null }));
  const analytics = recordedSummary(session);
  const recommended = weakTopics(analytics.topicPerformance);
  return { sessionId, completionReason, ...analytics, weakTopics: recommended, recommendedTopics: recommended, results };
}

export async function submitPreparationAnswers(userId, module, sessionId, input) {
  const collection = await getPrepSessionsCollection();
  for (;;) {
    const session = await readWithClock(collection, { userId, module, sessionId });
    if (session.status === 'completed') return completionResult(session);
    if (session.status !== 'active') throw ownershipError();
    const expired = hasExpired(session);
    if (expired) input = {};
    const supplied = input.answers === undefined ? {} : input.answers;
    const { fields, accepted, stale } = answerChanges(session, supplied, input.answerVersions, true);
    const answers = validatedAnswers(session.questions, { ...session.answers, ...accepted });
    const completedAt = expired ? deadlineFor(session) : session.serverNow;
    const elapsedSeconds = elapsedTime(session, completedAt);
    const completionReason = expired ? 'expired' : 'submitted';
    const questionIds = new Set(session.questions.map((question) => question.id));
    const markedForReview = Array.isArray(input.markedForReview) ? input.markedForReview.filter((id) => questionIds.has(id)) : [];
    const grade = gradeSession(session, answers, elapsedSeconds);
    if (module === 'interview') {
      const requireFeedback = input.requireEvaluatedAnswers === true;
      if (requireFeedback && stale.length) throw evaluationConflict('A newer answer has been saved. Review it before completion.');
      for (const item of grade.results) {
        if (item.answer === null) continue;
        const id = item.questionId;
        const entry = session.evaluations?.[id];
        const version = fields[`answerVersions.${id}`] ?? session.answerVersions?.[id];
        if (entry?.result && entry.version === version && entry.answer === item.answer) item.evaluation = entry.result;
        else if (requireFeedback) throw evaluationConflict('Evaluate each current answer before completing the interview.');
      }
    }
    const update = await collection.updateOne({ ...activeRevision(session), ...(!expired && deadlineGuard(session)) }, {
      $set: { ...fields, status: 'completed', completedAt, completionReason, markedForReview, ...grade },
      ...(module === 'interview' && { $unset: { evaluations: '' } })
    });
    if (update.matchedCount) return completionResult({ ...session, completedAt, completionReason, ...grade });
  }
}

function evaluationConflict(message) {
  const error = new Error(message);
  error.statusCode = 409;
  error.code = 'INTERVIEW_EVALUATION_CONFLICT';
  return error;
}

export async function evaluateInterviewAnswer(input, userId) {
  const { questionId, sessionId, answerVersion } = input;
  if (typeof questionId !== 'string' || !questionId) throw queryError('A valid reviewed question is required.');
  if (answerVersion !== undefined && (!sessionId || !Number.isSafeInteger(answerVersion) || answerVersion < 1)) {
    throw queryError('A session and positive integer answer version are required.');
  }
  if (sessionId === undefined) {
    const question = (await studentBank('interview')).find(q => q._id === questionId);
    if (!question) throw queryError('A valid reviewed question is required.');
    const answer = validatedAnswer(question, input.answer);
    if (!answer) throw queryError('Answer is required.');
    return assessInterviewAnswer(question, answer);
  }
  if (typeof sessionId !== 'string' || !sessionId) throw queryError('A valid session ID is required.');
  const collection = await getPrepSessionsCollection();
  const scope = { userId, module: 'interview', sessionId };
  for (;;) {
    const session = await findSession(collection, scope);
    const question = session.questions.find((item) => item.id === questionId);
    if (!question) throw queryError('A valid reviewed question is required.');
    const answer = validatedAnswer(question, input.answer);
    if (!answer) throw queryError('Answer is required.');
    // Preserve preview requests from older clients that do not identify a saved revision.
    if (answerVersion === undefined) return assessInterviewAnswer(question, answer);
    if (session.status !== 'active' || session.answerVersions?.[questionId] !== answerVersion || session.answers?.[questionId] !== answer) {
      throw evaluationConflict('This answer has changed or the interview is complete.');
    }
    const entry = session.evaluations?.[questionId];
    if (entry?.version === answerVersion && entry.answer === answer) {
      if (entry.result) return entry.result;
      if (entry.expiresAt > new Date()) throw evaluationConflict('This answer is being evaluated. Try again shortly.');
    }

    // Reserve this revision before calling Gemini, including across server instances.
    // An abandoned reservation expires after the transport's 20-second timeout.
    const field = `evaluations.${questionId}`;
    const requestId = randomUUID();
    const claim = await collection.updateOne(activeRevision(session), {
      $set: { [field]: { answer, version: answerVersion, requestId, expiresAt: new Date(Date.now() + 60_000) } },
      $inc: { answersRevision: 1 }
    });
    if (!claim.matchedCount) continue;
    const result = await assessInterviewAnswer(question, answer);
    const saved = await collection.updateOne({
      ...scope, status: 'active', [`answers.${questionId}`]: answer,
      [`answerVersions.${questionId}`]: answerVersion, [`${field}.requestId`]: requestId
    }, { $set: { [field]: { answer, version: answerVersion, result } }, $inc: { answersRevision: 1 } });
    if (!saved.matchedCount) throw evaluationConflict('This evaluation was superseded by a newer draft or completion.');
    return result;
  }
}
