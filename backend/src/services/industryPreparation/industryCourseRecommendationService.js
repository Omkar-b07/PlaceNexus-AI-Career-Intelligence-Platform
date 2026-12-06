import { getIndustryJobRolesCollection } from '../database.js';
import { listResourceCatalog, recommendIndustryCourses } from '../careerRoadmapService.js';
import { getDomainDefinition } from './branchDomainCatalog.js';
import { getStudentBranchDomainAccess } from './branchDomainPolicy.js';

function recommendationError(message, code, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function selectedRoleId(query = {}) {
  if (query.roleId === undefined) return '';
  if (typeof query.roleId !== 'string') {
    throw recommendationError('roleId must be text.', 'INVALID_INDUSTRY_COURSE_QUERY');
  }
  const value = query.roleId.trim();
  if (value.length > 120) {
    throw recommendationError('roleId is too long.', 'INVALID_INDUSTRY_COURSE_QUERY');
  }
  return value;
}

export async function listIndustryCourseRecommendationsForStudent(user, query = {}, options = {}) {
  if (!user?.id || (user.role && user.role !== 'STUDENT')) {
    throw recommendationError('Course recommendations are available to student accounts.', 'STUDENT_ACCESS_REQUIRED', 403);
  }

  const roleId = selectedRoleId(query);
  const access = await (options.getAccess || getStudentBranchDomainAccess)(user, options.policyOptions || {});
  const permittedDomainIds = access.permittedDomains.map((domain) => domain.id);
  const rolesCollection = await (options.rolesCollection || getIndustryJobRolesCollection());
  const roleDocuments = await rolesCollection.find({
    domainId: { $in: permittedDomainIds },
    active: true
  }).sort({ title: 1 }).toArray();
  const roles = roleDocuments.map((role) => {
    const domain = getDomainDefinition(role.domainId);
    return {
      ...role,
      domain: { id: role.domainId, label: domain?.label || role.domainId }
    };
  });
  const selectedRole = roleId ? roles.find((role) => role.id === roleId) : null;
  if (roleId && !selectedRole) {
    throw recommendationError('Job role was not found.', 'INDUSTRY_JOB_ROLE_NOT_FOUND', 404);
  }

  const courses = await (options.getCourses || ((userId) => listResourceCatalog(userId, 'courses')))(user.id);
  return {
    branch: access.branch,
    domains: access.permittedDomains,
    selectedRole: selectedRole ? {
      id: selectedRole.id,
      title: selectedRole.title,
      domain: selectedRole.domain
    } : null,
    items: recommendIndustryCourses(courses, roles, selectedRole, access.branch.label)
  };
}
