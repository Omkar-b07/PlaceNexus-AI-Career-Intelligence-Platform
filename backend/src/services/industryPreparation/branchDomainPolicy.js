import { getStudentProfile } from '../profileService.js';
import { getBranchDomainMappingsCollection } from '../database.js';
import { getBranchDefinition, getDomainDefinition } from './branchDomainCatalog.js';

function policyError(message, code, statusCode = 403) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function dependencyOptions(options = {}) {
  return {
    getProfile: options.getProfile || getStudentProfile,
    mappingsCollection: options.mappingsCollection || getBranchDomainMappingsCollection()
  };
}

export async function getStudentBranchDomainAccess(user, options = {}) {
  const { getProfile, mappingsCollection } = dependencyOptions(options);
  const profile = await getProfile(user);
  const branchId = String(profile?.branch || '').trim();
  if (!branchId) {
    throw policyError('Complete your student profile with a supported branch before accessing industry preparation.', 'PROFILE_BRANCH_REQUIRED');
  }
  const branch = getBranchDefinition(branchId);
  if (!branch) {
    throw policyError('Your registered branch is not supported for industry preparation.', 'UNSUPPORTED_STUDENT_BRANCH');
  }

  const mappings = await mappingsCollection;
  const documents = await mappings.find({ branchId, active: true }).sort({ domainId: 1 }).toArray();
  const permittedDomains = documents
    .map((mapping) => getDomainDefinition(mapping.domainId))
    .filter(Boolean)
    .map((domain) => ({ id: domain.id, label: domain.label }));

  return {
    branch: { id: branch.id, label: branch.label },
    permittedDomains
  };
}

export async function getPermittedPreparationDomains(user, options = {}) {
  return (await getStudentBranchDomainAccess(user, options)).permittedDomains;
}

export async function assertDomainPermittedForStudent(user, domainId, options = {}) {
  const domain = getDomainDefinition(domainId);
  if (!domain) {
    throw policyError('Choose a valid industry preparation domain.', 'INVALID_INDUSTRY_DOMAIN', 400);
  }
  const access = await getStudentBranchDomainAccess(user, options);
  if (!access.permittedDomains.some((permittedDomain) => permittedDomain.id === domain.id)) {
    throw policyError('Your registered branch is not permitted to access this preparation domain.', 'INDUSTRY_DOMAIN_ACCESS_DENIED');
  }
  return domain;
}

export async function assertResourceDomainPermittedForStudent(user, resource, options = {}) {
  const domainIds = typeof resource === 'object' && resource
    ? Array.isArray(resource.domainIds) ? resource.domainIds : [resource.domainId]
    : [];
  const normalizedDomainIds = [...new Set(domainIds.filter((domainId) => typeof domainId === 'string' && domainId.trim()))];
  if (!normalizedDomainIds.length) {
    throw policyError('The requested preparation resource has no valid domain.', 'INVALID_INDUSTRY_RESOURCE_DOMAIN', 400);
  }
  for (const domainId of normalizedDomainIds) {
    if (!getDomainDefinition(domainId)) {
      throw policyError('The requested preparation resource has no valid domain.', 'INVALID_INDUSTRY_RESOURCE_DOMAIN', 400);
    }
  }
  const access = await getStudentBranchDomainAccess(user, options);
  if (!normalizedDomainIds.some((domainId) => access.permittedDomains.some((domain) => domain.id === domainId))) {
    throw policyError('Your registered branch is not permitted to access this preparation resource.', 'INDUSTRY_DOMAIN_ACCESS_DENIED');
  }
  return resource;
}
