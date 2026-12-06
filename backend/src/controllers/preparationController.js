import { listActivePreparationSessions, savePreparationPosition, createPreparationSession, evaluateInterviewAnswer, getPreparationDashboard, getPreparationHistory, getPreparationSession, listPreparationQuestions, listPreparationTopics, savePreparationAnswers, submitPreparationAnswers } from '../services/preparationService.js';

function invalid(message) {
  const error = new Error(message);
  error.code = 'INVALID_PREPARATION_REQUEST';
  error.statusCode = 400;
  return error;
}

function validateModule(module) {
  if (!['aptitude','interview'].includes(module)) throw invalid('A valid preparation module is required.');
}

export async function getPrepDashboard(req, res, next) {
  try { validateModule(req.preparationModule); res.json({ success:true, data:await getPreparationDashboard(req.user.id, req.preparationModule) }); }
  catch (error) { next(error); }
}

export async function getPrepTopics(req, res, next) {
  try { validateModule(req.preparationModule); res.json({ success:true, data:await listPreparationTopics(req.preparationModule) }); }
  catch (error) { next(error); }
}

export async function getPrepQuestions(req, res, next) {
  try {
    validateModule(req.preparationModule);
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
    if (!Number.isInteger(page) || page < 1) throw invalid('page must be a positive integer.');
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw invalid('limit must be between 1 and 50.');
    for (const field of ['category', 'topic', 'difficulty']) {
      if (req.query[field] !== undefined && (typeof req.query[field] !== 'string' || !req.query[field].trim())) throw invalid(`${field} must be non-empty text.`);
    }
    const data = await listPreparationQuestions(req.preparationModule, {
      page,
      limit,
      category: req.query.category,
      topic: req.query.topic,
      difficulty: req.query.difficulty
    });
    res.json({ success:true, data });
  } catch (error) { next(error); }
}

export async function createPrepSession(req, res, next) {
  try { validateModule(req.preparationModule); res.status(201).json({ success:true, data:await createPreparationSession(req.user.id, req.preparationModule, req.body || {}) }); }
  catch (error) { next(error); }
}

export async function getActivePrepSessions(req, res, next) {
  try {
    validateModule(req.preparationModule);
    const items = await listActivePreparationSessions(req.user.id, req.preparationModule);
    res.set('Cache-Control', 'no-store').json({ success: true, data: { items } });
  } catch (error) { next(error); }
}

export async function savePrepPosition(req, res, next) {
  try {
    validateModule(req.preparationModule);
    const data = await savePreparationPosition(req.user.id, req.preparationModule, req.params.sessionId, req.body?.currentQuestionIndex, req.body?.previousIndex);
    res.json({ success: true, data });
  } catch (error) { next(error); }
}

export async function getPrepSession(req, res, next) {
  try {
    validateModule(req.preparationModule);
    const data = await getPreparationSession(req.user.id, req.preparationModule, req.params.sessionId);
    res.set('Cache-Control', 'no-store').json({ success:true, data });
  }
  catch (error) { next(error); }
}

export async function submitPrepSession(req, res, next) {
  try { validateModule(req.preparationModule); res.json({ success:true, data:await submitPreparationAnswers(req.user.id, req.preparationModule, req.params.sessionId, req.body || {}) }); }
  catch (error) { next(error); }
}

export async function savePrepSessionAnswers(req, res, next) {
  try { validateModule(req.preparationModule); res.json({ success:true, data:await savePreparationAnswers(req.user.id, req.preparationModule, req.params.sessionId, req.body || {}) }); }
  catch (error) { next(error); }
}

export async function getPrepHistory(req, res, next) {
  try { validateModule(req.preparationModule); res.json({ success:true, data:{ items:await getPreparationHistory(req.user.id, req.preparationModule) } }); }
  catch (error) { next(error); }
}

export async function getPrepPerformance(req, res, next) {
  try { validateModule(req.preparationModule); res.json({ success:true, data:await getPreparationDashboard(req.user.id, req.preparationModule) }); }
  catch (error) { next(error); }
}

export async function getGroupDiscussionResources(req, res, next) {
  try {
    validateModule(req.preparationModule);
    if (req.preparationModule !== 'interview') throw invalid('Group discussion resources are available in interview preparation.');
    const result = await listPreparationQuestions('interview', {
      page: 1,
      limit: 50,
      category: 'Group Discussion'
    });
    res.json({ success:true, data:result });
  } catch (error) { next(error); }
}

export async function evaluatePrepAnswer(req, res, next) {
  try {
    validateModule(req.preparationModule);
    if (req.preparationModule !== 'interview') throw invalid('Answer evaluation is available in interview preparation.');
    res.json({ success:true, data:await evaluateInterviewAnswer(req.body || {}, req.user.id) });
  } catch (error) { next(error); }
}
