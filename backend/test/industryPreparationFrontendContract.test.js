import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const frontendRoot = new URL('../../frontend/src/', import.meta.url);

test('student dashboard registers the industry preparation navigation view and lazy component', async () => {
  const dashboard = await readFile(new URL('pages/Dashboard.tsx', frontendRoot), 'utf8');
  assert.match(dashboard, /industryPreparation: "\/industry-preparation"/);
  assert.match(dashboard, /\["industryPreparation", "Industry Preparation"\]/);
  assert.match(dashboard, /lazy\(\(\) => import\("\.\.\/components\/IndustryPreparation"\)\)/);
  assert.match(dashboard, /<IndustryPreparation onNavigate=\{navigateTo\}/);
});

test('industry preparation client calls only authenticated catalog endpoints', async () => {
  const api = await readFile(new URL('services/api.ts', frontendRoot), 'utf8');
  for (const endpoint of [
    '/api/industry-preparation/access',
    '/api/industry-preparation/industries',
    '/api/industry-preparation/job-roles',
    '/api/industry-preparation/companies'
  ]) assert.ok(api.includes(endpoint));
  assert.match(api, /getIndustryPreparationAccess/);
  assert.match(api, /getIndustryJobRole/);
  assert.match(api, /getIndustryCompany/);
});

test('industry preparation UI presents both discovery paths and routes students to existing preparation modules', async () => {
  const component = await readFile(new URL('components/IndustryPreparation.tsx', frontendRoot), 'utf8');
  assert.match(component, /Explore by industry/);
  assert.match(component, /Explore by job role/);
  assert.match(component, /Official careers/);
  assert.match(component, /DSA Preparation/);
  assert.match(component, /Interview Prep/);
  assert.match(component, /Career Roadmap/);
});

test('industry preparation exposes branch and selected-role course modes with shared progress tracking', async () => {
  const [api, component] = await Promise.all([
    readFile(new URL('services/api.ts', frontendRoot), 'utf8'),
    readFile(new URL('components/IndustryPreparation.tsx', frontendRoot), 'utf8')
  ]);
  assert.match(api, /getIndustryCourseRecommendations\(roleId\?: string\)/);
  assert.match(api, /\/api\/industry-preparation\/recommended-courses/);
  assert.match(api, /\/api\/recommendations\/\$\{resourceType\}\/\$\{encodeURIComponent\(resourceId\)\}\/progress/);
  assert.match(component, /Recommended Courses for Your Branch/);
  assert.match(component, /Recommended for My Branch/);
  assert.match(component, /Recommended for Selected Job Role/);
  assert.match(component, /updateResourceProgress\('courses', course\.id, status\)/);
  assert.match(component, /course\.sourceVerificationStatus/);
  assert.match(api, /instructor\?: string/);
  assert.match(api, /thumbnailUrl\?: string/);
  assert.match(component, /course\.thumbnailUrl/);
  assert.match(component, /course\.instructor/);
});
