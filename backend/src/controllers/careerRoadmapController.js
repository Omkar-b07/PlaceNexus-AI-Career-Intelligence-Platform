import {
  completeRoadmapTask,
  generateCareerRoadmap,
  getOwnedCareerRoadmap,
  getRoadmapEvidence,
  listCareerRoadmaps,
  listResourceCatalog,
  saveResourceProgress
} from '../services/careerRoadmapService.js';
import { findJob } from '../services/jobService.js';

export async function generateRoadmap(req, res, next) {
  try {
    const roadmap = await generateCareerRoadmap(req.user, req.body, { requestId: req.requestId });
    return res.status(200).json({ success: true, data: roadmap });
  } catch (error) {
    return next(error);
  }
}

export async function listRoadmaps(req, res, next) {
  try {
    const items = await listCareerRoadmaps(req.user.id);
    return res.status(200).json({ success: true, data: { items } });
  } catch (error) {
    return next(error);
  }
}

export async function getEvidence(req, res, next) {
  try {
    return res.status(200).json({ success: true, data: await getRoadmapEvidence(req.user.id) });
  } catch (error) {
    return next(error);
  }
}

export async function getRoadmap(req, res, next) {
  try {
    const roadmap = await getOwnedCareerRoadmap(req.user.id, req.params.roadmapId);
    return res.status(200).json({ success: true, data: roadmap });
  } catch (error) {
    return next(error);
  }
}

export async function updateRoadmapTask(req, res, next) {
  try {
    await completeRoadmapTask(req.user.id, req.params.roadmapId, req.params.taskId, req.body?.completed);
    const roadmap = await getOwnedCareerRoadmap(req.user.id, req.params.roadmapId);
    return res.status(200).json({ success: true, data: roadmap });
  } catch (error) {
    return next(error);
  }
}

export async function regenerateRoadmap(req, res, next) {
  try {
    const current = await getOwnedCareerRoadmap(req.user.id, req.params.roadmapId);
    let targetInput;
    if (current.target?.jobId) {
      const job = await findJob(current.target.jobId);
      if (job?.jobStatus === 'PUBLISHED' && job.status === 'active') {
        targetInput = { jobId: current.target.jobId };
      }
    }
    targetInput ||= {
      jobDescription: current.target.jobDescription,
      targetRole: current.target.role
    };
    const roadmap = await generateCareerRoadmap(req.user, {
      ...targetInput,
      evidenceMode: current.evidenceMode,
      weeks: current.weeks,
      preferences: current.preferences
    }, { force: true, roadmapId: current.id });
    return res.status(200).json({ success: true, data: roadmap });
  } catch (error) {
    return next(error);
  }
}

function catalogType(req) {
  return req.params.resourceType === 'courses' ? 'courses'
    : req.params.resourceType === 'certifications' ? 'certifications'
      : null;
}

export async function getResourceCatalog(req, res, next) {
  try {
    const type = catalogType(req);
    if (!type) {
      const error = new Error('Catalog type must be courses or certifications.');
      error.statusCode = 404;
      error.code = 'RESOURCE_NOT_FOUND';
      throw error;
    }
    const items = await listResourceCatalog(req.user.id, type, req.query);
    return res.status(200).json({ success: true, data: { items } });
  } catch (error) {
    return next(error);
  }
}

export async function updateResourceProgress(req, res, next) {
  try {
    const type = catalogType(req);
    if (!type) {
      const error = new Error('Catalog type must be courses or certifications.');
      error.statusCode = 404;
      error.code = 'RESOURCE_NOT_FOUND';
      throw error;
    }
    const result = await saveResourceProgress(req.user.id, type, req.params.resourceId, req.body || {});
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return next(error);
  }
}
