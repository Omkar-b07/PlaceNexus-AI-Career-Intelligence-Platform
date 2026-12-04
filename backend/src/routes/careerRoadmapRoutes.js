import { Router } from 'express';
import {
  generateRoadmap,
  getEvidence,
  getRoadmap,
  listRoadmaps,
  regenerateRoadmap,
  updateRoadmapTask
} from '../controllers/careerRoadmapController.js';
import { roadmapGenerationLimit } from '../middleware/roadmapGenerationLimit.js';

const router = Router();

router.post('/generate', roadmapGenerationLimit, generateRoadmap);
router.get('/', listRoadmaps);
router.get('/evidence', getEvidence);
router.get('/:roadmapId', getRoadmap);
router.patch('/:roadmapId/tasks/:taskId', updateRoadmapTask);
router.post('/:roadmapId/regenerate', roadmapGenerationLimit, regenerateRoadmap);

export default router;
