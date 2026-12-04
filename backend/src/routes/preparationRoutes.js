import { Router } from 'express';
import { requireStudent } from '../middleware/requireStudent.js';
import { createPrepSession, evaluatePrepAnswer, getGroupDiscussionResources, getPrepDashboard, getPrepHistory, getPrepPerformance, getPrepQuestions, getPrepTopics, savePrepSessionAnswers, submitPrepSession } from '../controllers/preparationController.js';

const router = Router();
router.use(requireStudent);
router.get('/dashboard', getPrepDashboard);
router.get('/performance', getPrepPerformance);
router.get('/topics', getPrepTopics);
router.get('/questions', getPrepQuestions);
router.post('/sessions', createPrepSession);
router.post('/sessions/:sessionId/answers', savePrepSessionAnswers);
router.post('/sessions/:sessionId/complete', submitPrepSession);
router.post('/sessions/:sessionId/submit', submitPrepSession);
router.post('/evaluate-answer', evaluatePrepAnswer);
router.get('/group-discussions', getGroupDiscussionResources);
router.get('/history', getPrepHistory);
export default router;
