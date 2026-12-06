import assert from 'node:assert/strict';
import test from 'node:test';
import { branchOptions, getBranchDefinition, initialBranchDomainMappings } from '../src/services/industryPreparation/branchDomainCatalog.js';
import { initialIndustryCompanies, initialIndustryDomains, initialIndustryJobRoles } from '../src/services/industryPreparation/initialIndustryCatalog.js';
import { seedInitialIndustryCatalog } from '../src/services/industryPreparation/industryCatalogSeedService.js';
import { listIndustryCourseRecommendationsForStudent } from '../src/services/industryPreparation/industryCourseRecommendationService.js';
import { listResourceCatalog } from '../src/services/careerRoadmapService.js';
import {
  getCompanyForStudent,
  getIndustryForStudent,
  listCompaniesForStudent,
  listIndustriesForStudent,
  listJobRolesForStudent,
  parseCatalogQuery
} from '../src/services/industryPreparation/industryCatalogService.js';

function copy(value) { return JSON.parse(JSON.stringify(value)); }

function valueMatches(value, expected) {
  if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
    if ('$in' in expected) return Array.isArray(value) ? value.some((item) => expected.$in.includes(item)) : expected.$in.includes(value);
    if ('$regex' in expected) {
      const regex = new RegExp(expected.$regex, expected.$options || '');
      return Array.isArray(value) ? value.some((item) => regex.test(String(item))) : regex.test(String(value || ''));
    }
  }
  return Array.isArray(value) ? value.includes(expected) : value === expected;
}

function matches(document, filter = {}) {
  const direct = Object.entries(filter).filter(([key]) => key !== '$or');
  if (!direct.every(([key, expected]) => valueMatches(document[key], expected))) return false;
  return !filter.$or || filter.$or.some((alternative) => matches(document, alternative));
}

function memoryCollection(initialDocuments = []) {
  const documents = initialDocuments.map(copy);
  return {
    documents,
    async findOne(filter) { const found = documents.find((document) => matches(document, filter)); return found ? copy(found) : null; },
    find(filter = {}) {
      let selected = documents.filter((document) => matches(document, filter));
      return {
        sort(order) {
          selected = [...selected].sort((left, right) => Object.entries(order).reduce((result, [key, direction]) => result || String(left[key] || '').localeCompare(String(right[key] || '')) * direction, 0));
          return this;
        },
        skip(amount) { selected = selected.slice(amount); return this; },
        limit(amount) { selected = selected.slice(0, amount); return this; },
        async toArray() { return copy(selected); }
      };
    },
    async countDocuments(filter) { return documents.filter((document) => matches(document, filter)).length; },
    async updateOne(filter, update, options = {}) {
      const existing = documents.find((document) => matches(document, filter));
      if (existing) return { matchedCount: 1, upsertedCount: 0 };
      if (!options.upsert) return { matchedCount: 0, upsertedCount: 0 };
      documents.push({ ...copy(filter), ...copy(update.$setOnInsert || {}) });
      return { matchedCount: 0, upsertedCount: 1 };
    }
  };
}

function accessForBranch(branchId) {
  const branch = getBranchDefinition(branchId);
  return {
    branch: { id: branch.id, label: branch.label },
    permittedDomains: initialBranchDomainMappings
      .filter((mapping) => mapping.branchId === branchId)
      .map((mapping) => ({ id: mapping.domainId, label: mapping.domainId }))
  };
}

function catalogOptions(branchId) {
  return {
    getAccess: async () => accessForBranch(branchId),
    industriesCollection: memoryCollection(initialIndustryDomains),
    rolesCollection: memoryCollection(initialIndustryJobRoles),
    companiesCollection: memoryCollection(initialIndustryCompanies)
  };
}

for (const [roleId, courseId, requiredSkills] of [
  ['embedded-systems-engineer', 'udemy-microcontroller-embedded-driver-development', ['C', 'Microcontrollers', 'SPI', 'I2C']],
  ['vlsi-design-engineer', 'udemy-verilog-hdl-digital-design-rtl', ['Verilog', 'VLSI Design']]
]) {
  test(`a permitted student gets a verified course covering required skills for ${roleId}`, async () => {
    const student = { id: 'student-1', role: 'STUDENT' };
    const options = catalogOptions('electronics-and-telecommunication-engineering');
    options.getCourses = (userId) => listResourceCatalog(userId, 'courses', {}, memoryCollection([]));
    const result = await listIndustryCourseRecommendationsForStudent(student, { roleId }, options);
    assert.equal(result.selectedRole.id, roleId);
    const course = result.items.find((item) => item.id === courseId);
    assert.ok(course, `Expected ${courseId} in the selected role's recommendations`);
    assert.equal(course.relevance, 'JOB_ROLE_RECOMMENDED');
    assert.equal(course.provider, 'Udemy');
    assert.equal(course.sourceVerificationStatus, 'VERIFIED_PAGE');
    assert.equal(course.sourceUrl, course.url);
    assert.ok(Number.isFinite(Date.parse(course.sourceVerifiedAt)));
    for (const skill of requiredSkills) assert.ok(course.matchedSkills.includes(skill), skill);
  });
}

test('the MVP catalog exposes at least one industry and job role to every canonical branch', async () => {
  for (const branch of branchOptions) {
    const options = catalogOptions(branch.id);
    const [industries, roles] = await Promise.all([
      listIndustriesForStudent({ id: `student-${branch.id}` }, {}, options),
      listJobRolesForStudent({ id: `student-${branch.id}` }, {}, options)
    ]);
    assert.ok(industries.items.length > 0, `${branch.label} should see an industry`);
    assert.ok(roles.items.length > 0, `${branch.label} should see a job role`);
  }
});

test('catalog listing scopes industries, roles, and companies to the authenticated branch access', async () => {
  const cse = catalogOptions('computer-science-engineering');
  const civil = catalogOptions('civil-engineering');
  const [cseIndustries, cseRoles, cseCompanies, civilCompanies] = await Promise.all([
    listIndustriesForStudent({ id: 'cse-student' }, {}, cse),
    listJobRolesForStudent({ id: 'cse-student' }, {}, cse),
    listCompaniesForStudent({ id: 'cse-student' }, {}, cse),
    listCompaniesForStudent({ id: 'civil-student' }, {}, civil)
  ]);
  assert.ok(cseIndustries.items.every((item) => item.id === 'software-and-it'));
  assert.ok(cseRoles.items.every((item) => item.domain.id === 'software-and-it'));
  assert.ok(cseCompanies.items.some((item) => item.id === 'tata-consultancy-services'));
  assert.equal(cseCompanies.items.some((item) => item.id === 'larsen-and-toubro'), false);
  assert.ok(civilCompanies.items.some((item) => item.id === 'larsen-and-toubro'));
});

test('rejects direct catalog access outside a student branch and validates search pagination', async () => {
  const cse = catalogOptions('computer-science-engineering');
  await assert.rejects(
    getIndustryForStudent({ id: 'cse-student' }, 'civil-and-construction', cse),
    { code: 'INDUSTRY_DOMAIN_ACCESS_DENIED' }
  );
  await assert.rejects(
    getCompanyForStudent({ id: 'cse-student' }, 'larsen-and-toubro', cse),
    { code: 'INDUSTRY_DOMAIN_ACCESS_DENIED' }
  );
  await assert.rejects(
    listJobRolesForStudent({ id: 'cse-student' }, { domainId: 'civil-and-construction' }, cse),
    { code: 'INDUSTRY_DOMAIN_ACCESS_DENIED' }
  );
  const searched = await listJobRolesForStudent({ id: 'cse-student' }, { search: 'full stack', page: 1, limit: 1 }, cse);
  assert.deepEqual(searched.items.map((role) => role.id), ['full-stack-developer']);
  assert.deepEqual(searched.pagination, { page: 1, limit: 1, total: 1, totalPages: 1 });
  assert.throws(() => parseCatalogQuery({ page: '0' }), { code: 'INVALID_INDUSTRY_CATALOG_QUERY' });
  assert.throws(() => parseCatalogQuery({ limit: '51' }), { code: 'INVALID_INDUSTRY_CATALOG_QUERY' });
});

test('catalog seed is idempotent and retains existing administrator-managed catalog records', async () => {
  const industries = memoryCollection();
  const roles = memoryCollection();
  const companies = memoryCollection();
  const first = await seedInitialIndustryCatalog({ industriesCollection: industries, rolesCollection: roles, companiesCollection: companies, now: '2026-12-04T00:00:00.000Z' });
  assert.equal(first.industries.inserted, initialIndustryDomains.length);
  assert.equal(first.jobRoles.inserted, initialIndustryJobRoles.length);
  assert.equal(first.companies.inserted, initialIndustryCompanies.length);

  const managed = companies.documents.find((company) => company.id === 'tata-consultancy-services');
  managed.description = 'TPO-managed description';
  managed.updatedBy = 'tpo-1';
  const second = await seedInitialIndustryCatalog({ industriesCollection: industries, rolesCollection: roles, companiesCollection: companies, now: '2026-12-05T00:00:00.000Z' });
  assert.equal(second.companies.inserted, 0);
  assert.equal(managed.description, 'TPO-managed description');
  assert.equal(managed.updatedBy, 'tpo-1');
});
