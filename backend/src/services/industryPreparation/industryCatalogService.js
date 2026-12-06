import {
  getIndustryCompaniesCollection,
  getIndustryDomainsCollection,
  getIndustryJobRolesCollection
} from '../database.js';
import { getDomainDefinition } from './branchDomainCatalog.js';
import { getStudentBranchDomainAccess } from './branchDomainPolicy.js';

const MAX_LIMIT = 50;

function catalogError(message, code = 'INVALID_INDUSTRY_CATALOG_QUERY', statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function positiveInteger(value, fallback, label) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(String(value)) || Number(value) < 1) throw catalogError(`${label} must be a positive integer.`);
  return Number(value);
}

function safeText(value, label, maxLength = 160) {
  if (value === undefined) return '';
  if (typeof value !== 'string') throw catalogError(`${label} must be text.`);
  return value.trim().slice(0, maxLength);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseCatalogQuery(query = {}) {
  const page = positiveInteger(query.page, 1, 'page');
  const limit = positiveInteger(query.limit, 12, 'limit');
  if (limit > MAX_LIMIT) throw catalogError(`limit must not exceed ${MAX_LIMIT}.`);
  const search = safeText(query.search, 'search', 100);
  const domainId = safeText(query.domainId, 'domainId', 120);
  if (domainId && !getDomainDefinition(domainId)) throw catalogError('Choose a valid domainId.');
  return { page, limit, search, domainId };
}

function pagination(page, limit, total) {
  return { page, limit, total, totalPages: total ? Math.ceil(total / limit) : 0 };
}

function source(provenance = {}) {
  return {
    sourceUrl: provenance.sourceUrl || '',
    sourceTitle: provenance.sourceTitle || '',
    publisher: provenance.publisher || '',
    verificationStatus: provenance.verificationStatus || 'UNVERIFIED',
    lastVerifiedAt: provenance.lastVerifiedAt || null
  };
}

function publicIndustry(document) {
  return {
    id: document.id,
    title: document.title,
    description: document.description,
    focusAreas: document.focusAreas || [],
    accent: document.accent || 'lime',
    source: source(document.provenance)
  };
}

function publicRole(document) {
  const domain = getDomainDefinition(document.domainId);
  return {
    id: document.id,
    domain: { id: document.domainId, label: domain?.label || document.domainId },
    title: document.title,
    description: document.description,
    responsibilities: document.responsibilities || [],
    requiredSkills: document.requiredSkills || [],
    recommendedTopics: document.recommendedTopics || [],
    interviewTopics: document.interviewTopics || [],
    preparationPath: document.preparationPath || [],
    recommendedModules: document.recommendedModules || [],
    source: source(document.provenance)
  };
}

function publicCompany(document, visibleRoleIds = null) {
  const roleIds = document.relevantRoleIds || [];
  return {
    id: document.id,
    name: document.name,
    description: document.description,
    domains: (document.domainIds || []).map((domainId) => {
      const domain = getDomainDefinition(domainId);
      return { id: domainId, label: domain?.label || domainId };
    }),
    relevantRoleIds: visibleRoleIds === null ? roleIds : roleIds.filter((id) => visibleRoleIds.has(id)),
    careerPageUrl: document.careerPageUrl,
    source: source(document.provenance),
    availabilityNotice: 'Use the official career page for current openings. PlaceX does not publish recruitment stages, eligibility criteria, or salary details here.'
  };
}

async function accessForStudent(user, options) {
  return (options.getAccess || getStudentBranchDomainAccess)(user, options.policyOptions || {});
}

function allowedDomainIds(access, requestedDomainId) {
  const permitted = new Set(access.permittedDomains.map((domain) => domain.id));
  if (requestedDomainId && !permitted.has(requestedDomainId)) {
    throw catalogError('Your registered branch is not permitted to access this preparation domain.', 'INDUSTRY_DOMAIN_ACCESS_DENIED', 403);
  }
  return requestedDomainId ? [requestedDomainId] : [...permitted];
}

function scopedSearch(filter, search, fields) {
  if (!search) return filter;
  return { ...filter, $or: fields.map((field) => ({ [field]: { $regex: escapeRegex(search), $options: 'i' } })) };
}

async function paged(collection, filter, page, limit, sort) {
  const [items, total] = await Promise.all([
    collection.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).toArray(),
    collection.countDocuments(filter)
  ]);
  return { items, pagination: pagination(page, limit, total) };
}

export async function listIndustriesForStudent(user, query, options = {}) {
  const parsed = parseCatalogQuery(query);
  const access = await accessForStudent(user, options);
  const ids = allowedDomainIds(access, parsed.domainId);
  const collection = await (options.industriesCollection || getIndustryDomainsCollection());
  const result = await paged(collection, scopedSearch({ id: { $in: ids }, active: true }, parsed.search, ['title', 'description']), parsed.page, parsed.limit, { title: 1 });
  return { ...result, items: result.items.map(publicIndustry), access };
}

export async function getIndustryForStudent(user, industryId, options = {}) {
  const id = safeText(industryId, 'industryId', 120);
  const collection = await (options.industriesCollection || getIndustryDomainsCollection());
  const industry = await collection.findOne({ id, active: true });
  if (!industry) throw catalogError('Industry was not found.', 'INDUSTRY_NOT_FOUND', 404);
  const access = await accessForStudent(user, options);
  allowedDomainIds(access, id);
  const rolesCollection = await (options.rolesCollection || getIndustryJobRolesCollection());
  const companiesCollection = await (options.companiesCollection || getIndustryCompaniesCollection());
  const [roles, companies] = await Promise.all([
    rolesCollection.find({ domainId: id, active: true }).sort({ title: 1 }).toArray(),
    companiesCollection.find({ domainIds: id, active: true }).sort({ name: 1 }).toArray()
  ]);
  return {
    industry: publicIndustry(industry),
    jobRoles: roles.map(publicRole),
    companies: companies.map((company) => publicCompany(company)),
    access
  };
}

export async function listJobRolesForStudent(user, query, options = {}) {
  const parsed = parseCatalogQuery(query);
  const access = await accessForStudent(user, options);
  const domainIds = allowedDomainIds(access, parsed.domainId);
  const collection = await (options.rolesCollection || getIndustryJobRolesCollection());
  const result = await paged(collection, scopedSearch({ domainId: { $in: domainIds }, active: true }, parsed.search, ['title', 'description', 'requiredSkills']), parsed.page, parsed.limit, { title: 1 });
  return { ...result, items: result.items.map(publicRole), access };
}

export async function getJobRoleForStudent(user, roleId, options = {}) {
  const id = safeText(roleId, 'roleId', 120);
  const collection = await (options.rolesCollection || getIndustryJobRolesCollection());
  const role = await collection.findOne({ id, active: true });
  if (!role) throw catalogError('Job role was not found.', 'INDUSTRY_JOB_ROLE_NOT_FOUND', 404);
  const access = await accessForStudent(user, options);
  allowedDomainIds(access, role.domainId);
  const companiesCollection = await (options.companiesCollection || getIndustryCompaniesCollection());
  const companies = await companiesCollection.find({ relevantRoleIds: role.id, active: true }).sort({ name: 1 }).toArray();
  return { role: publicRole(role), companies: companies.map((company) => publicCompany(company)), access };
}

export async function listCompaniesForStudent(user, query, options = {}) {
  const parsed = parseCatalogQuery(query);
  const access = await accessForStudent(user, options);
  const domainIds = allowedDomainIds(access, parsed.domainId);
  const collection = await (options.companiesCollection || getIndustryCompaniesCollection());
  const result = await paged(collection, scopedSearch({ domainIds: { $in: domainIds }, active: true }, parsed.search, ['name', 'description']), parsed.page, parsed.limit, { name: 1 });
  return { ...result, items: result.items.map((company) => publicCompany(company)), access };
}

export async function getCompanyForStudent(user, companyId, options = {}) {
  const id = safeText(companyId, 'companyId', 120);
  const collection = await (options.companiesCollection || getIndustryCompaniesCollection());
  const company = await collection.findOne({ id, active: true });
  if (!company) throw catalogError('Company was not found.', 'INDUSTRY_COMPANY_NOT_FOUND', 404);
  const access = await accessForStudent(user, options);
  const permittedIds = new Set(allowedDomainIds(access, ''));
  if (!(company.domainIds || []).some((domainId) => permittedIds.has(domainId))) {
    throw catalogError('Your registered branch is not permitted to access this company record.', 'INDUSTRY_DOMAIN_ACCESS_DENIED', 403);
  }
  const rolesCollection = await (options.rolesCollection || getIndustryJobRolesCollection());
  const roles = await rolesCollection.find({ id: { $in: company.relevantRoleIds || [] }, active: true }).sort({ title: 1 }).toArray();
  const visibleRoles = roles.filter((role) => permittedIds.has(role.domainId));
  const visibleRoleIds = new Set(visibleRoles.map((role) => role.id));
  return { company: publicCompany(company, visibleRoleIds), jobRoles: visibleRoles.map(publicRole), access };
}
