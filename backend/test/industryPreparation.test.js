import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import app from '../src/app.js';
import { requireAdmin } from '../src/middleware/requireAdmin.js';
import { initialBranchDomainMappings } from '../src/services/industryPreparation/branchDomainCatalog.js';
import {
  normalizeMappingIdentifiers,
  seedInitialBranchDomainMappings,
  setBranchDomainMappingStatus,
  upsertBranchDomainMapping
} from '../src/services/industryPreparation/branchDomainMappingService.js';
import {
  assertDomainPermittedForStudent,
  assertResourceDomainPermittedForStudent,
  getStudentBranchDomainAccess
} from '../src/services/industryPreparation/branchDomainPolicy.js';
import { listIndustryCourseRecommendationsForStudent } from '../src/services/industryPreparation/industryCourseRecommendationService.js';
import { courseCatalog } from '../src/services/careerResourceCatalog.js';
import { assertVerifiedContentProvenance, normalizeContentProvenance } from '../src/services/industryPreparation/provenance.js';

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

function matches(document, filter) {
  return Object.entries(filter).every(([key, value]) => document[key] === value);
}

function collectionWith(initialDocuments = []) {
  const documents = initialDocuments.map(copy);
  return {
    documents,
    async findOne(filter) {
      const found = documents.find((document) => matches(document, filter));
      return found ? copy(found) : null;
    },
    find(filter = {}) {
      const selected = documents.filter((document) => matches(document, filter));
      return {
        sort(order) {
          const sorted = [...selected].sort((left, right) => {
            for (const [key, direction] of Object.entries(order)) {
              const comparison = String(left[key] || '').localeCompare(String(right[key] || ''));
              if (comparison) return direction < 0 ? -comparison : comparison;
            }
            return 0;
          });
          return { toArray: async () => copy(sorted) };
        }
      };
    },
    async updateOne(filter, update, options = {}) {
      const existing = documents.find((document) => matches(document, filter));
      if (existing) {
        Object.assign(existing, update.$set || {});
        return { matchedCount: 1, modifiedCount: 1, upsertedCount: 0 };
      }
      if (!options.upsert) return { matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
      documents.push({ ...copy(filter), ...copy(update.$setOnInsert || {}), ...copy(update.$set || {}) });
      return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
    }
  };
}

function policyOptions(branch, collection) {
  return {
    getProfile: async () => ({ branch }),
    mappingsCollection: collection
  };
}

function mapping(branchId, domainId, active = true) {
  return { branchId, domainId, active, createdAt: '2026-12-04T00:00:00.000Z', updatedAt: '2026-12-04T00:00:00.000Z' };
}

function invokeRequireAdmin(role) {
  return new Promise((resolve) => {
    requireAdmin({ user: { id: 'user-1', role } }, {}, (error) => resolve(error || null));
  });
}

test('returns only active domains for the authenticated student profile branch', async () => {
  const collection = collectionWith([
    mapping('computer-science-engineering', 'software-and-it'),
    mapping('computer-science-engineering', 'computing-fundamentals'),
    mapping('computer-science-engineering', 'cloud-and-networking', false),
    mapping('civil-engineering', 'civil-and-construction')
  ]);
  const access = await getStudentBranchDomainAccess(
    { id: 'student-1', role: 'STUDENT', branch: 'civil-engineering' },
    policyOptions('computer-science-engineering', collection)
  );

  assert.deepEqual(access.branch, { id: 'computer-science-engineering', label: 'Computer Science and Engineering' });
  assert.deepEqual(access.permittedDomains.map((domain) => domain.id), ['computing-fundamentals', 'software-and-it']);
  // A branch value attached to the request/user cannot override the stored profile branch.
  assert.equal(access.permittedDomains.some((domain) => domain.id === 'civil-and-construction'), false);
});

test('denies missing, unsupported, inactive, and cross-domain student access', async () => {
  const activeCollection = collectionWith([mapping('computer-science-engineering', 'software-and-it')]);
  await assert.rejects(
    getStudentBranchDomainAccess({ id: 'student-1' }, policyOptions('', activeCollection)),
    { code: 'PROFILE_BRANCH_REQUIRED' }
  );
  await assert.rejects(
    getStudentBranchDomainAccess({ id: 'student-1' }, policyOptions('unsupported-branch', activeCollection)),
    { code: 'UNSUPPORTED_STUDENT_BRANCH' }
  );

  const inactiveCollection = collectionWith([mapping('computer-science-engineering', 'software-and-it', false)]);
  await assert.rejects(
    assertDomainPermittedForStudent({ id: 'student-1' }, 'software-and-it', policyOptions('computer-science-engineering', inactiveCollection)),
    { code: 'INDUSTRY_DOMAIN_ACCESS_DENIED' }
  );
  await assert.rejects(
    assertDomainPermittedForStudent({ id: 'student-1' }, 'civil-and-construction', policyOptions('computer-science-engineering', activeCollection)),
    { code: 'INDUSTRY_DOMAIN_ACCESS_DENIED' }
  );
  await assert.rejects(
    assertResourceDomainPermittedForStudent({ id: 'student-1' }, { domainId: '' }, policyOptions('computer-science-engineering', activeCollection)),
    { code: 'INVALID_INDUSTRY_RESOURCE_DOMAIN' }
  );
});

test('industry course recommendations use the stored branch access and reject roles outside it', async () => {
  const roleDocuments = [
    { id: 'full-stack-developer', domainId: 'software-and-it', title: 'Full Stack Developer', active: true, requiredSkills: ['React', 'Node.js'], recommendedTopics: ['REST API'] },
    { id: 'civil-site-engineer', domainId: 'civil-and-construction', title: 'Civil Site Engineer', active: true, requiredSkills: ['AutoCAD'], recommendedTopics: [] }
  ];
  const rolesCollection = {
    find(filter) {
      return {
        sort() { return this; },
        async toArray() {
          return roleDocuments.filter((role) => filter.domainId.$in.includes(role.domainId) && role.active === filter.active);
        }
      };
    }
  };
  const options = {
    getAccess: async () => ({
      branch: { id: 'computer-science-engineering', label: 'Computer Science and Engineering' },
      permittedDomains: [{ id: 'software-and-it', label: 'Software and IT' }]
    }),
    rolesCollection,
    getCourses: async () => courseCatalog
  };
  const branchRecommendations = await listIndustryCourseRecommendationsForStudent(
    { id: 'student-1', role: 'STUDENT' }, { branchId: 'civil-engineering' }, options
  );
  assert.equal(branchRecommendations.branch.id, 'computer-science-engineering');
  assert.equal(branchRecommendations.items.some((course) => course.id === 'udemy-mern-fullstack-guide'), true);

  const roleRecommendations = await listIndustryCourseRecommendationsForStudent(
    { id: 'student-1', role: 'STUDENT' }, { roleId: 'full-stack-developer' }, options
  );
  assert.equal(roleRecommendations.selectedRole.id, 'full-stack-developer');
  assert.equal(roleRecommendations.items[0].relevance, 'JOB_ROLE_RECOMMENDED');

  await assert.rejects(
    listIndustryCourseRecommendationsForStudent({ id: 'student-1', role: 'STUDENT' }, { roleId: 'civil-site-engineer' }, options),
    { code: 'INDUSTRY_JOB_ROLE_NOT_FOUND', statusCode: 404 }
  );
  await assert.rejects(
    listIndustryCourseRecommendationsForStudent({ id: 'student-1', role: 'STUDENT' }, { roleId: 7 }, options),
    { code: 'INVALID_INDUSTRY_COURSE_QUERY', statusCode: 400 }
  );
  await assert.rejects(
    listIndustryCourseRecommendationsForStudent({ id: 'user-1', role: 'TPO' }, {}, options),
    { code: 'STUDENT_ACCESS_REQUIRED', statusCode: 403 }
  );
});

test('validates mapping identifiers and updates a unique mapping rather than creating duplicates', async () => {
  assert.throws(
    () => normalizeMappingIdentifiers({ branchId: 'not-a-branch', domainId: 'software-and-it' }),
    { code: 'INVALID_BRANCH_DOMAIN_MAPPING' }
  );
  assert.throws(
    () => normalizeMappingIdentifiers({ branchId: 'computer-science-engineering', domainId: 'not-a-domain' }),
    { code: 'INVALID_BRANCH_DOMAIN_MAPPING' }
  );

  const collection = collectionWith();
  const actor = { id: 'tpo-1', role: 'TPO' };
  await upsertBranchDomainMapping({ branchId: 'computer-science-engineering', domainId: 'software-and-it' }, actor, { collection });
  const updated = await upsertBranchDomainMapping({
    branchId: 'computer-science-engineering', domainId: 'software-and-it', active: false, administrativeNote: 'Temporarily paused.'
  }, actor, { collection });

  assert.equal(collection.documents.length, 1);
  assert.equal(updated.active, false);
  assert.equal(updated.administrativeNote, 'Temporarily paused.');
  await setBranchDomainMappingStatus({ branchId: 'computer-science-engineering', domainId: 'software-and-it' }, true, actor, { collection });
  assert.equal(collection.documents[0].active, true);
});

test('initial mapping seed is idempotent and does not overwrite administrator-managed records', async () => {
  const collection = collectionWith();
  const first = await seedInitialBranchDomainMappings({ collection, now: '2026-12-04T00:00:00.000Z' });
  assert.equal(first.inserted, initialBranchDomainMappings.length);
  assert.equal(collection.documents.length, initialBranchDomainMappings.length);

  const managed = collection.documents.find((document) => document.branchId === 'computer-science-engineering' && document.domainId === 'software-and-it');
  managed.active = false;
  managed.administrativeNote = 'TPO-managed state';
  managed.updatedBy = 'tpo-1';

  const second = await seedInitialBranchDomainMappings({ collection, now: '2026-12-05T00:00:00.000Z' });
  assert.deepEqual(second, { total: initialBranchDomainMappings.length, inserted: 0, existing: initialBranchDomainMappings.length });
  assert.equal(managed.active, false);
  assert.equal(managed.administrativeNote, 'TPO-managed state');
  assert.equal(managed.updatedBy, 'tpo-1');
});

test('TPO and ADMIN pass mapping-management authorization while students are denied', async () => {
  assert.equal(await invokeRequireAdmin('TPO'), null);
  assert.equal(await invokeRequireAdmin('ADMIN'), null);
  const studentError = await invokeRequireAdmin('STUDENT');
  assert.equal(studentError?.code, 'ADMIN_ACCESS_REQUIRED');
});

test('provenance normalization requires complete evidence before content is verified', () => {
  const verified = normalizeContentProvenance({
    sourceUrl: 'https://example.edu/careers', sourceTitle: 'Career information', publisher: 'Example University',
    accessedAt: '2026-12-01T00:00:00Z', evidenceSummary: 'Published eligibility guidance.', verificationStatus: 'VERIFIED',
    verifiedBy: 'tpo-1', lastVerifiedAt: '2026-12-02T00:00:00Z'
  }, { now: '2026-12-04T00:00:00.000Z' });
  assert.equal(verified.revisionTimestamp, '2026-12-04T00:00:00.000Z');
  assert.equal(assertVerifiedContentProvenance(verified).verificationStatus, 'VERIFIED');
  assert.throws(
    () => normalizeContentProvenance({ verificationStatus: 'VERIFIED' }),
    { code: 'INVALID_CONTENT_PROVENANCE' }
  );
});

test('industry preparation APIs require authentication before either student or admin access', async (context) => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));

  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of [
    '/api/industry-preparation/domains',
    '/api/industry-preparation/access',
    '/api/industry-preparation/recommended-courses',
    '/api/industry-preparation/industries',
    '/api/industry-preparation/industries/software-and-it',
    '/api/industry-preparation/job-roles',
    '/api/industry-preparation/job-roles/software-engineer',
    '/api/industry-preparation/companies',
    '/api/industry-preparation/companies/tata-consultancy-services',
    '/api/industry-preparation/admin/branch-domain-mappings'
  ]) {
    const response = await fetch(base + path);
    const payload = await response.json();
    assert.equal(response.status, 401);
    assert.equal(payload.error.code, 'AUTHENTICATION_REQUIRED');
  }
});
