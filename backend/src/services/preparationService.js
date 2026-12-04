import { randomUUID } from 'node:crypto';
import { getPrepQuestionsCollection, getPrepSessionsCollection } from './database.js';
import { PREPARATION_QUESTION_BANK } from './preparationQuestionBank.js';
import { requestGeminiJson } from './aiService.js';

const aptitudeCategories = ['Quantitative Aptitude', 'Logical Reasoning', 'Verbal Ability', 'Data Interpretation', 'Technical Aptitude'];
const interviewCategories = ['Technical Interview', 'HR Interview', 'Group Discussion', 'Resume and Project Interview'];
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

function categoriesFor(module) {
  return module === 'aptitude' ? aptitudeCategories : interviewCategories;
}

function publicQuestion(question) {
  return {
    id: question._id,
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
    seedPromise = collection.bulkWrite(PREPARATION_QUESTION_BANK.map((question) => {
      const module = aptitudeCategories.includes(question.category) ? 'aptitude' : 'interview';
      const { id, ...fields } = question;
      return {
        updateOne: {
          filter: { _id: id },
          update: { $setOnInsert: { ...fields, module, active: true, createdAt: new Date(), updatedAt: new Date() } },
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

function questionFilter(module, filters = {}) {
  const filter = { module, active: true };
  if (filters.category) filter.category = filters.category;
  if (filters.topic) filter.topic = filters.topic;
  if (filters.difficulty) filter.difficulty = filters.difficulty;
  return filter;
}

export async function listPreparationTopics(module) {
  const collection = await questionCollection();
  const filter = questionFilter(module);
  const [categories, topics] = await Promise.all([
    collection.distinct('category', filter),
    collection.distinct('topic', filter)
  ]);
  return { categories: categories.sort(), topics: topics.sort() };
}

export async function listPreparationQuestions(module, filters = {}) {
  const collection = await questionCollection();
  const filter = questionFilter(module, filters);
  const [questions, total] = await Promise.all([
    collection.find(filter, { projection: { correctAnswer: 0, explanation: 0 } })
      .sort({ category: 1, topic: 1, _id: 1 })
      .skip((filters.page - 1) * filters.limit)
      .limit(filters.limit)
      .toArray(),
    collection.countDocuments(filter)
  ]);
  return { questions: questions.map(publicQuestion), pagination: { page: filters.page, limit: filters.limit, total } };
}

export async function getPreparationDashboard(userId, module) {
  const questions = await questionCollection();
  const sessionsCollection = await getPrepSessionsCollection();
  const filter = { userId, module, status: 'completed' };
  const [sessions, summaryRows, topicRows, coverageRows, availableQuestions, categoryCounts, topicValues] = await Promise.all([
    sessionsCollection.find(filter).sort({ completedAt: -1 }).limit(5).toArray(),
    sessionsCollection.aggregate([
      { $match: filter },
      { $group: {
        _id: null,
        totalQuestionsAttempted: { $sum: { $ifNull: ['$analytics.attempted', 0] } },
        scoredAttempts: { $sum: { $ifNull: ['$analytics.scoredAttempts', 0] } },
        correctAnswers: { $sum: { $ifNull: ['$analytics.correct', 0] } },
        elapsedSeconds: { $sum: { $ifNull: ['$analytics.elapsedSeconds', 0] } },
        mockTestsCompleted: { $sum: { $cond: [{ $ne: ['$mode', 'topic'] }, 1, 0] } }
      } }
    ]).toArray(),
    sessionsCollection.aggregate([
      { $match: filter },
      { $project: { topicPairs: { $objectToArray: { $ifNull: ['$analytics.topicPerformance', {}] } } } },
      { $unwind: '$topicPairs' },
      { $group: {
        _id: '$topicPairs.k',
        attempted: { $sum: '$topicPairs.v.attempted' },
        correct: { $sum: '$topicPairs.v.correct' }
      } }
    ]).toArray(),
    sessionsCollection.aggregate([
      { $match: filter },
      { $unwind: '$questions' },
      { $group: { _id: '$questions.id' } },
      { $count: 'coveredQuestions' }
    ]).toArray(),
    questions.countDocuments(questionFilter(module)),
    Promise.all(categoriesFor(module).map(async (category) => [
      category,
      await questions.countDocuments(questionFilter(module, { category }))
    ])),
    questions.distinct('topic', questionFilter(module))
  ]);

  const summary = summaryRows[0] || {};
  const attempted = summary.totalQuestionsAttempted || 0;
  const scoredAttempts = summary.scoredAttempts || 0;
  const correct = summary.correctAnswers || 0;
  const elapsedSeconds = summary.elapsedSeconds || 0;
  const history = sessions.map((session) => {
    return {
      id: session.sessionId,
      title: session.title,
      mode: session.mode,
      totalQuestions: session.analytics?.total || 0,
      correct: session.analytics?.correct || 0,
      attempted: session.analytics?.attempted || 0,
      accuracy: session.analytics?.accuracy ?? null,
      elapsedSeconds: session.analytics?.elapsedSeconds || 0,
      completedAt: session.completedAt
    };
  });
  const topicPerformance = topicRows.map((values) => ({
    topic: values._id,
    attempted: values.attempted,
    correct: values.correct,
    accuracy: values.attempted ? Math.round(values.correct / values.attempted * 100) : 0
  })).sort((a, b) => a.accuracy - b.accuracy);

  return {
    availableQuestions,
    topicCount: topicValues.length,
    categoryCounts: Object.fromEntries(categoryCounts),
    totalQuestionsAttempted: attempted,
    correctAnswers: correct,
    accuracy: scoredAttempts ? Math.round(correct / scoredAttempts * 100) : null,
    averageTimePerQuestion: attempted ? Math.round(elapsedSeconds / attempted) : 0,
    mockTestsCompleted: summary.mockTestsCompleted || 0,
    overallProgress: availableQuestions ? Math.min(100, Math.round((coverageRows[0]?.coveredQuestions || 0) / availableQuestions * 100)) : 0,
    topicPerformance,
    recommendedTopics: topicPerformance.filter((item) => item.accuracy < 70).slice(0, 4).map((item) => item.topic),
    recentActivity: history.slice(0, 5)
  };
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
  const mode = ['topic', 'timed', 'mock', 'mixed'].includes(input.mode) ? input.mode : 'topic';
  const difficulty = ['Beginner', 'Intermediate', 'Advanced'].includes(input.difficulty) ? input.difficulty : '';
  const count = Math.max(1, Math.min(40, Number(input.questionCount) || 10));
  const collection = await questionCollection();
  const candidates = await collection.find(questionFilter(module, {
    category: input.category,
    topic: input.topic,
    difficulty
  })).toArray();
  const questions = randomSample(candidates, Math.min(count, candidates.length));
  if (!questions.length) throw queryError('No reviewed questions match these filters.');
  const sessionId = randomUUID();
  const session = {
    sessionId,
    userId,
    module,
    mode,
    title: input.title || (mode === 'mock' ? 'Full preparation mock test' : 'Topic practice'),
    difficulty: difficulty || 'Mixed',
    durationSeconds: Math.max(60, Math.min(7200, Number(input.durationSeconds) || 900)),
    status: 'active',
    answers: {},
    markedForReview: [],
    startedAt: new Date(),
    completedAt: null,
    questions: questions.map((question) => ({
      ...publicQuestion(question),
      correctAnswer: question.correctAnswer,
      explanation: question.explanation
    }))
  };
  await (await getPrepSessionsCollection()).insertOne(session);
  return { id: sessionId, mode, durationSeconds: session.durationSeconds, questions: session.questions.map(({ correctAnswer, explanation, ...question }) => question) };
}

export async function savePreparationAnswers(userId, module, sessionId, input) {
  const collection = await getPrepSessionsCollection();
  const session = await collection.findOne({ sessionId, userId, module, status: 'active' });
  if (!session) throw ownershipError();
  const answers = input.answers;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw queryError('Answers must be an object keyed by question ID.');
  const questionIds = new Set(session.questions.map((question) => question.id));
  if (Object.entries(answers).some(([id, answer]) => !questionIds.has(id) || typeof answer !== 'string' || answer.length > 5000)) {
    throw queryError('Answers must refer to questions in this session and contain text.');
  }
  const update = await collection.updateOne(
    { _id: session._id, userId, status: 'active' },
    { $set: { answers: { ...session.answers, ...answers }, updatedAt: new Date() } }
  );
  if (!update.matchedCount) throw ownershipError();
  return { saved: Object.keys(answers).length };
}

export async function getPreparationHistory(userId, module) {
  const collection = await getPrepSessionsCollection();
  const sessions = await collection.find({ userId, module, status: 'completed' }).sort({ completedAt: -1 }).limit(100).toArray();
  return sessions.map((session) => ({
    id: session.sessionId,
    title: session.title,
    mode: session.mode,
    totalQuestions: session.analytics?.total || 0,
    correct: session.analytics?.correct || 0,
    attempted: session.analytics?.attempted || 0,
    accuracy: session.analytics?.accuracy ?? null,
    elapsedSeconds: session.analytics?.elapsedSeconds || 0,
    completedAt: session.completedAt
  }));
}

export async function submitPreparationAnswers(userId, module, sessionId, input) {
  const sessions = await getPrepSessionsCollection();
  const session = await sessions.findOne({ sessionId, userId, module, status: 'active' });
  if (!session) throw ownershipError();
  if (input.answers !== undefined && (!input.answers || typeof input.answers !== 'object' || Array.isArray(input.answers))) {
    throw queryError('Answers must be an object keyed by question ID.');
  }
  const suppliedAnswers = input.answers || {};
  const questionIds = new Set(session.questions.map((question) => question.id));
  if (Object.entries(suppliedAnswers).some(([id, answer]) => !questionIds.has(id) || typeof answer !== 'string' || answer.length > 5000)) {
    throw queryError('Answers must refer to questions in this session and contain text.');
  }
  const answers = { ...session.answers, ...suppliedAnswers };
  const questionCollection = await getPrepQuestionsCollection();
  const authoritativeQuestions = await questionCollection.find({ _id: { $in: [...questionIds] }, module, active: true }).toArray();
  const questionById = new Map(authoritativeQuestions.map((question) => [question._id, question]));
  const elapsedSeconds = Math.max(0, Math.min(session.durationSeconds, Number(input.elapsedSeconds) || 0));
  const markedForReview = Array.isArray(input.markedForReview) ? input.markedForReview.filter((id) => questionIds.has(id)) : [];
  const completedAt = new Date();
  let correct = 0;
  let attempted = 0;
  let scoredAttempts = 0;
  const topicPerformance = {};
  const results = session.questions.map((snapshot) => {
    const question = questionById.get(snapshot.id);
    if (!question) throw queryError('A question in this session is no longer available.');
    const rawAnswer = answers[snapshot.id];
    const answer = typeof rawAnswer === 'string' ? rawAnswer.trim() : '';
    const answered = answer.length > 0;
    const isScored = question.type === 'mcq';
    const isCorrect = isScored ? answered && question.correctAnswer === answer : null;
    if (answered) attempted += 1;
    if (isScored && answered) scoredAttempts += 1;
    if (isCorrect === true) correct += 1;
    if (isScored) {
      if (!topicPerformance[question.topic]) topicPerformance[question.topic] = { attempted: 0, correct: 0 };
      if (answered) topicPerformance[question.topic].attempted += 1;
      if (isCorrect === true) topicPerformance[question.topic].correct += 1;
    }
    return {
      questionId: question._id,
      answer: answered ? answer : null,
      correctAnswer: question.correctAnswer,
      isCorrect,
      explanation: question.explanation || '',
      topic: question.topic
    };
  });
  const analytics = {
    total: session.questions.length,
    attempted,
    scoredAttempts,
    correct,
    incorrect: scoredAttempts - correct,
    unattempted: session.questions.length - attempted,
    accuracy: scoredAttempts ? Math.round(correct / scoredAttempts * 100) : null,
    elapsedSeconds,
    averageTimePerQuestion: attempted ? Math.round(elapsedSeconds / attempted) : 0,
    topicPerformance
  };
  const update = await sessions.updateOne(
    { _id: session._id, userId, status: 'active' },
    { $set: { status: 'completed', answers, markedForReview, completedAt, analytics, results } }
  );
  if (!update.matchedCount) throw queryError('This session has already been completed.');
  const weakTopics = Object.entries(topicPerformance)
    .filter(([, values]) => values.attempted && values.correct / values.attempted < 0.7)
    .map(([topic]) => topic);
  return { sessionId, ...analytics, weakTopics, recommendedTopics: weakTopics, results };
}

export async function evaluateInterviewAnswer(input) {
  const collection = await questionCollection();
  const question = await collection.findOne({ _id: input.questionId, module: 'interview', active: true });
  if (!question) throw queryError('A valid reviewed question is required.');
  const answer = typeof input.answer === 'string' ? input.answer.trim() : '';
  if (!answer) throw queryError('Answer is required.');
  if (question.type === 'mcq') {
    return {
      isCorrect: answer === question.correctAnswer,
      referenceAnswer: question.correctAnswer,
      explanation: question.explanation,
      feedback: {
        strengths: ['You selected a concise answer.'],
        weakAreas: ['Review the explanation and related concept.'],
        suggestions: ['Connect the concept to a practical example.']
      }
    };
  }
  try {
    const schema = {
      type: 'OBJECT',
      properties: {
        technicalCorrectness: { type: 'STRING' },
        completeness: { type: 'STRING' },
        clarity: { type: 'STRING' },
        relevance: { type: 'STRING' },
        communication: { type: 'STRING' },
        strengths: { type: 'ARRAY', items: { type: 'STRING' } },
        weakAreas: { type: 'ARRAY', items: { type: 'STRING' } },
        suggestions: { type: 'ARRAY', items: { type: 'STRING' } }
      },
      required: ['technicalCorrectness', 'completeness', 'clarity', 'relevance', 'communication', 'strengths', 'weakAreas', 'suggestions']
    };
    const parsed = await requestGeminiJson(
      `Evaluate this practice interview answer using constructive feedback only. Do not invent facts about the student. Question: ${question.question}\nReference approach: ${question.correctAnswer}\nStudent answer: ${answer}`,
      'Gemini returned no feedback.',
      { responseSchema: schema }
    );
    return { isCorrect: null, referenceAnswer: question.correctAnswer, explanation: question.explanation, feedback: parsed, source: 'Gemini evaluation' };
  } catch {
    const length = answer.length;
    return {
      isCorrect: null,
      referenceAnswer: question.correctAnswer,
      explanation: question.explanation,
      feedback: {
        technicalCorrectness: length > 80 ? 'Your answer includes enough detail to evaluate.' : 'Add a relevant technical or behavioral example.',
        completeness: length > 120 ? 'Your response appears reasonably complete.' : 'Cover context, action, and outcome more explicitly.',
        clarity: length > 40 ? 'The response is usable for practice.' : 'Make the main point clearer and more direct.',
        relevance: 'Connect each point to the interview question.',
        communication: 'Use concise sentences and explain one example at a time.',
        strengths: ['You attempted the question and identified a response direction.'],
        weakAreas: [length < 80 ? 'The answer is brief.' : 'Review whether every claim is supported.'],
        suggestions: ['Practice a 60–90 second answer and revise it against the reference approach.']
      },
      source: 'Deterministic fallback'
    };
  }
}
