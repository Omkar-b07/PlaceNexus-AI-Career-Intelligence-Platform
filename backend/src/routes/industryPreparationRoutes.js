import { Router } from 'express';
import {
  getBranchDomainMappings,
  getCompanies,
  getCompany,
  getIndustries,
  getIndustry,
  getJobRole,
  getJobRoles,
  getPermittedDomains,
  getPreparationAccess,
  getRecommendedCourses,
  putBranchDomainMapping,
  updateBranchDomainMappingStatus
} from '../controllers/industryPreparationController.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requireStudent } from '../middleware/requireStudent.js';

const router = Router();

// The parent app mount applies requireAuth. Students can only obtain domains
// derived from their stored profile; this router accepts no branch override.
router.get('/domains', requireStudent, getPermittedDomains);
router.get('/access', requireStudent, getPreparationAccess);
router.get('/recommended-courses', requireStudent, getRecommendedCourses);
router.get('/industries', requireStudent, getIndustries);
router.get('/industries/:industryId', requireStudent, getIndustry);
router.get('/job-roles', requireStudent, getJobRoles);
router.get('/job-roles/:roleId', requireStudent, getJobRole);
router.get('/companies', requireStudent, getCompanies);
router.get('/companies/:companyId', requireStudent, getCompany);

router.get('/admin/branch-domain-mappings', requireAdmin, getBranchDomainMappings);
router.put('/admin/branch-domain-mappings/:branchId/:domainId', requireAdmin, putBranchDomainMapping);
router.patch('/admin/branch-domain-mappings/:branchId/:domainId/status', requireAdmin, updateBranchDomainMappingStatus);

export default router;
