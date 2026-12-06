import {
  listBranchDomainMappings,
  normalizeMappingIdentifiers,
  setBranchDomainMappingStatus,
  upsertBranchDomainMapping
} from '../services/industryPreparation/branchDomainMappingService.js';
import {
  getPermittedPreparationDomains,
  getStudentBranchDomainAccess
} from '../services/industryPreparation/branchDomainPolicy.js';
import {
  getCompanyForStudent,
  getIndustryForStudent,
  getJobRoleForStudent,
  listCompaniesForStudent,
  listIndustriesForStudent,
  listJobRolesForStudent
} from '../services/industryPreparation/industryCatalogService.js';
import { listIndustryCourseRecommendationsForStudent } from '../services/industryPreparation/industryCourseRecommendationService.js';

function requestError(message) {
  const error = new Error(message);
  error.code = 'INVALID_BRANCH_DOMAIN_MAPPING';
  error.statusCode = 400;
  return error;
}

function mappingInputFromRequest(req) {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const branchId = String(req.params.branchId || '').trim();
  const domainId = String(req.params.domainId || '').trim();
  if (body.branchId !== undefined && String(body.branchId).trim() !== branchId) {
    throw requestError('branchId must match the route identifier.');
  }
  if (body.domainId !== undefined && String(body.domainId).trim() !== domainId) {
    throw requestError('domainId must match the route identifier.');
  }
  return { ...body, branchId, domainId };
}

export async function getPermittedDomains(req, res, next) {
  try {
    const domains = await getPermittedPreparationDomains(req.user);
    return res.json({ success: true, data: { domains } });
  } catch (error) { return next(error); }
}

export async function getPreparationAccess(req, res, next) {
  try {
    return res.json({ success: true, data: await getStudentBranchDomainAccess(req.user) });
  } catch (error) { return next(error); }
}

export async function getRecommendedCourses(req, res, next) {
  try {
    const data = await listIndustryCourseRecommendationsForStudent(req.user, req.query);
    return res.json({ success: true, data });
  } catch (error) { return next(error); }
}

export async function getIndustries(req, res, next) {
  try {
    const data = await listIndustriesForStudent(req.user, req.query);
    return res.json({ success: true, data: { industries: data.items, pagination: data.pagination, access: data.access } });
  } catch (error) { return next(error); }
}

export async function getIndustry(req, res, next) {
  try {
    return res.json({ success: true, data: await getIndustryForStudent(req.user, req.params.industryId) });
  } catch (error) { return next(error); }
}

export async function getJobRoles(req, res, next) {
  try {
    const data = await listJobRolesForStudent(req.user, req.query);
    return res.json({ success: true, data: { jobRoles: data.items, pagination: data.pagination, access: data.access } });
  } catch (error) { return next(error); }
}

export async function getJobRole(req, res, next) {
  try {
    return res.json({ success: true, data: await getJobRoleForStudent(req.user, req.params.roleId) });
  } catch (error) { return next(error); }
}

export async function getCompanies(req, res, next) {
  try {
    const data = await listCompaniesForStudent(req.user, req.query);
    return res.json({ success: true, data: { companies: data.items, pagination: data.pagination, access: data.access } });
  } catch (error) { return next(error); }
}

export async function getCompany(req, res, next) {
  try {
    return res.json({ success: true, data: await getCompanyForStudent(req.user, req.params.companyId) });
  } catch (error) { return next(error); }
}

export async function getBranchDomainMappings(_req, res, next) {
  try {
    return res.json({ success: true, data: { mappings: await listBranchDomainMappings() } });
  } catch (error) { return next(error); }
}

export async function putBranchDomainMapping(req, res, next) {
  try {
    const mapping = await upsertBranchDomainMapping(mappingInputFromRequest(req), req.user);
    return res.status(200).json({ success: true, data: { mapping } });
  } catch (error) { return next(error); }
}

export async function updateBranchDomainMappingStatus(req, res, next) {
  try {
    const identifiers = normalizeMappingIdentifiers(mappingInputFromRequest(req));
    const active = req.body?.active;
    const mapping = await setBranchDomainMappingStatus(identifiers, active, req.user);
    return res.json({ success: true, data: { mapping } });
  } catch (error) { return next(error); }
}
