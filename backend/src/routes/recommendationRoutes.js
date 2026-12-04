import { Router } from 'express';
import { getResourceCatalog, updateResourceProgress } from '../controllers/careerRoadmapController.js';

const router = Router();

router.get('/:resourceType', getResourceCatalog);
router.post('/:resourceType/:resourceId/save', updateResourceProgress);
router.patch('/:resourceType/:resourceId/progress', updateResourceProgress);

export default router;
