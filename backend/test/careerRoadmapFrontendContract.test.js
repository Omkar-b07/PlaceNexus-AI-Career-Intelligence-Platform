import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { matchesSkillFilter } from '../../shared/skillNormalization.mjs';
import { listResourceCatalog } from '../src/services/careerRoadmapService.js';
import { courseCatalog, certificationCatalog } from '../src/services/careerResourceCatalog.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const apiSourcePath = path.join(projectRoot, 'frontend', 'src', 'services', 'api.ts');
const pageSourcePath = path.join(projectRoot, 'frontend', 'src', 'components', 'CareerRoadmap.tsx');
const dsaPageSourcePath = path.join(projectRoot, 'frontend', 'src', 'components', 'DsaPreparation.tsx');

test('frontend sends the roadmap POST to its configured backend with auth and selected inputs', async () => {
  const [apiSource, pageSource] = await Promise.all([
    readFile(apiSourcePath, 'utf8'),
    readFile(pageSourcePath, 'utf8')
  ]);

  assert.match(apiSource, /const API_URL = import\.meta\.env\.VITE_API_URL \|\| 'http:\/\/localhost:5000'/);
  assert.match(apiSource, /headers\.set\('Authorization'/);
  assert.match(apiSource, /Bearer/);
  assert.match(apiSource, /request<CareerRoadmap>\('\/api\/career-roadmaps\/generate', \{/);
  assert.match(apiSource, /method: 'POST'/);
  assert.match(apiSource, /body: JSON\.stringify\(input\)/);
  assert.match(pageSource, /preferences: \{ budget, difficulty, hoursPerWeek \}/);
  assert.match(pageSource, /evidenceMode,\s*weeks,/);
  assert.match(pageSource, /jobId: selectedJob/);
  assert.match(pageSource, /jobDescription: jobDescription\.trim\(\)/);
});

test('course cards retain Udemy filters, verified links, saved progress, and bounded show-more behavior', async () => {
  const [pageSource, typeSource] = await Promise.all([
    readFile(pageSourcePath, 'utf8'),
    readFile(path.join(projectRoot, 'frontend', 'src', 'types', 'careerRoadmap.ts'), 'utf8')
  ]);

  assert.match(pageSource, /query\.includes\(providerFilter\.toLowerCase\(\)\)/);
  assert.match(pageSource, /!course\.priceStatus \|\| course\.priceStatus === resourceBudget/);
  assert.match(pageSource, /!course\.difficulty \|\| course\.difficulty === resourceDifficulty/);
  assert.match(pageSource, /visibleCourses\.slice\(0, 6\)/);
  assert.match(pageSource, /Show more courses/);
  assert.match(pageSource, /Reset filters/);
  assert.match(pageSource, /No skill gaps were identified/);
  assert.match(pageSource, /activeResourceFilters\.join/);
  assert.match(pageSource, /Filter counts \(recommendations → provider\/title → skill → price → difficulty\)/);
  assert.match(pageSource, /item\.reasons\.join/);
  assert.match(pageSource, /View course/);
  assert.match(pageSource, /updateProgress\('courses', course\.id/);
  assert.match(pageSource, /sourceVerificationStatus/);
  assert.match(typeSource, /sourceVerificationStatus\?/);
});

test('Roadmap skill filtering and exclusion reasons use the same alias matches as the catalog API', async () => {
  const page = await readFile(pageSourcePath, 'utf8');
  assert.match(page, /providerMatches\.filter\(\(course\) =>\s*matchesSkillFilter\(course\.skills, skillFilter\)/);
  assert.match(page, /if \(!matchesSkillFilter\(course\.skills, skillFilter\)\) reasons\.push\('skill filter'\)/);
  assert.match(page, /&& matchesSkillFilter\(certification\.skills, skillFilter\)/);
  const emptyProgress = { find: () => ({ toArray: async () => [] }) };
  for (const [type, catalog] of [['courses', courseCatalog], ['certifications', certificationCatalog]]) {
    for (const skill of [' ReactJS ', 'React', 'react js', 'PostgreSQL', 'Azure', 'Java', 'unlisted skill', '  ']) {
      const localIds = catalog.filter((item) => matchesSkillFilter(item.skills, skill)).map((item) => item.id);
      const fromApi = await listResourceCatalog('student-1', type, { skill }, emptyProgress);
      assert.deepEqual(localIds, fromApi.map((item) => item.id), `${type} filtered by "${skill}"`);
    }
  }
  assert.equal(matchesSkillFilter(['React'], ' ReactJS '), true);
  assert.equal(matchesSkillFilter(['JavaScript'], 'Java'), false);
});

test('Roadmap saves new courses and changes existing progress only on an explicit status selection', async () => {
  const page = await readFile(pageSourcePath, 'utf8');
  const courseActions = page.slice(page.indexOf('className="roadmap-resource-actions"'), page.indexOf('{visibleCertifications.map'));
  assert.match(courseActions, /resourceProgress == null[\s\S]+Loading course progress/);
  assert.match(courseActions, /<select[^>]*value=\{resourceProgress\[course\.id\]\}/);
  for (const [status, label] of [['saved', 'Saved'], ['in_progress', 'In progress'], ['completed', 'Completed']]) {
    assert.ok(courseActions.includes(`<option value="${status}">${label}</option>`));
  }
  assert.deepEqual([...courseActions.matchAll(/updateProgress\('courses', course\.id, ([^)]+)\)/g)].map((m) => m[1]),
    ['event.currentTarget.value', "'saved'"]);
});

test('DSA retry reloads problems, dashboard, and topic filters through the DSA API', async () => {
  const [pageSource, apiSource] = await Promise.all([
    readFile(dsaPageSourcePath, 'utf8'),
    readFile(apiSourcePath, 'utf8')
  ]);

  assert.match(pageSource, /getDsaTopics\(\).*?\}, \[reload\]\)/);
  assert.match(pageSource, /getDsaDashboard\(\).*?\}, \[reload\]\)/);
  assert.match(pageSource, /getDsaProblems\(\{ search: submittedSearch, difficulty, topic, status, page, limit: PAGE_SIZE \}\)/);
  assert.match(pageSource, /Try again<\/button>/);
  assert.match(apiSource, /request<DsaProblemResponse>\(`\/api\/dsa\/problems\?/);
  assert.match(apiSource, /request<DsaDashboard>\('\/api\/dsa\/dashboard'\)/);
});
