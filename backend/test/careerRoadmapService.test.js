import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completeRoadmapTask,
  generateCareerRoadmap,
  getOwnedCareerRoadmap,
  listResourceCatalog,
  recommendIndustryCourses,
  saveResourceProgress,
  validateResourceCatalog,
  __test
} from '../src/services/careerRoadmapService.js';
import { certificationCatalog, courseCatalog } from '../src/services/careerResourceCatalog.js';
import { resumeTextHash } from '../src/services/resumeAnalysisService.js';
import { skillsMatch } from '../src/services/skillNormalization.js';
import { roadmapGenerationLimit } from '../src/middleware/roadmapGenerationLimit.js';
import { initialBranchDomainMappings } from '../src/services/industryPreparation/branchDomainCatalog.js';
import { initialIndustryJobRoles } from '../src/services/industryPreparation/initialIndustryCatalog.js';

const description = 'We need a frontend developer who builds accessible React applications and collaborates with API teams.';
const jdAnalysis = {
  requiredSkills: ['React'],
  preferredSkills: ['Node.js'],
  tools: [],
  technologies: ['React', 'Node.js'],
  frameworks: ['React'],
  responsibilities: ['Build accessible applications'],
  roleKeywords: ['Frontend Developer'],
  sourceHash: 'test-hash'
};
const roadmapId = '123e4567-e89b-12d3-a456-426614174000';
const taskId = '123e4567-e89b-12d3-a456-426614174001';

function generated(weeks = 2, gaps = ['Node.js']) {
  const courses = __test.recommendedResources(
    courseCatalog,
    gaps,
    { role: 'Frontend Developer', jobDescription: description },
    { budget: 'ANY', difficulty: 'ANY', hoursPerWeek: 6 },
    'course',
    weeks
  );
  return {
    targetRole: 'Frontend Developer',
    jdSummary: 'Build accessible React applications and work with APIs.',
    weeklyPlan: Array.from({ length: weeks }, (_, index) => ({
      week: index + 1,
      objective: `Week ${index + 1} goal`,
      tasks: [
        { title: 'Study React', description: 'Review the required React patterns.', skill: 'React', estimatedHours: 2 },
        { title: 'Build a component', description: 'Implement a small accessible UI.', skill: 'React', estimatedHours: 3 }
      ]
    })),
    technicalQuestions: [{
      question: 'How does React render updates?',
      answer: 'Describe component state and rendering.',
      explanation: 'Connect the explanation to the role requirements.',
      relatedSkills: ['React']
    }, {
      question: 'How would you test an accessible component?',
      answer: 'Describe semantic markup and interaction checks.',
      explanation: 'Explain how a test validates user-facing behavior.',
      relatedSkills: ['React']
    }, {
      question: 'How do you handle an API error?',
      answer: 'Describe a visible error state and retry behavior.',
      explanation: 'Tie reliability to frontend experience.',
      relatedSkills: ['React']
    }],
    hrQuestions: [{ question: 'How do you handle feedback?', answerGuidance: 'Use a specific example and explain the outcome.' }],
    dsaTopics: [],
    practicalExercises: [{
      title: 'Accessible role page',
      description: 'Build a small interface with keyboard navigation and an API loading state.',
      relatedSkills: ['React'],
      estimatedHours: 5
    }],
    courseAdvice: courses.map((course) => ({
      catalogId: course.id,
      reason: 'Build practical skills for this target role.',
      relatedSkills: course.matchedSkills
    })),
    certificationAdvice: []
  };
}

function memoryRoadmaps(records = []) {
  return {
    records,
    async findOne(query) {
      return records.find((record) => Object.entries(query).every(([key, value]) => record[key] === value)) || null;
    },
    async insertOne(record) { records.push(record); },
    async replaceOne(query, record) {
      const index = records.findIndex((item) => item._id === query._id && item.userId === query.userId);
      if (index >= 0) records[index] = record;
    },
    async updateOne(query, update) {
      const record = records.find((item) => item._id === query._id && item.userId === query.userId);
      if (record) Object.assign(record, update.$set);
    }
  };
}

function profileModeOptions({ skills = ['React'], records = [] } = {}) {
  const collection = memoryRoadmaps(records);
  let resumeCalls = 0;
  let profileCalls = 0;
  let aiCalls = 0;
  return {
    collection,
    get counts() { return { resumeCalls, profileCalls, aiCalls }; },
    options: {
      findJob: async () => null,
      analyzeJobDescription: async () => jdAnalysis,
      getStudentProfile: async () => { profileCalls += 1; return { skills }; },
      getStoredProfile: async () => { resumeCalls += 1; return null; },
      ensureResumeAnalysis: async () => { resumeCalls += 1; throw new Error('Resume mode must not be read.'); },
      getRoadmaps: async () => collection,
      generateJson: async () => { aiCalls += 1; return generated(); }
    }
  };
}

const profileInput = { jobDescription: description, targetRole: 'Frontend Developer', evidenceMode: 'profile', weeks: 2 };

test('generates a structured roadmap from Profile Skills only and persists deterministic skill matching', async () => {
  const fixture = profileModeOptions();
  let structuredSchema;
  let generationPrompt;
  fixture.options.generateJson = async (prompt, _emptyMessage, options) => {
    generationPrompt = prompt;
    structuredSchema = options.responseSchema;
    return generated();
  };
  const roadmap = await generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, profileInput, fixture.options);

  assert.equal(roadmap.targetRole, 'Frontend Developer');
  assert.equal(roadmap.generationSource, 'gemini');
  assert.equal(roadmap.weeklyPlan.length, 2);
  assert.deepEqual(roadmap.skillMatch.requiredMatched, ['React']);
  assert.deepEqual(roadmap.skillMatch.preferredMissing, ['Node.js']);
  assert.deepEqual(roadmap.prioritizedGaps.map(({ skill, priority }) => [skill, priority]), [['Node.js', 'Medium']]);
  assert.equal(roadmap.id, fixture.collection.records[0]._id);
  assert.equal(JSON.stringify(fixture.collection.records[0]).includes('resumeText'), false);
  assert.equal(fixture.counts.resumeCalls, 0);
  assert.equal(fixture.counts.profileCalls, 1);
  assert.equal(structuredSchema.type, 'OBJECT');
  assert.ok(structuredSchema.properties.weeklyPlan);
  assert.match(generationPrompt, /exactly 3 technical questions/);
  assert.doesNotMatch(generationPrompt, /"technicalQuestions":\[\{"question":""/);
  assert.deepEqual(
    await getOwnedCareerRoadmap('student-1', roadmap.id, fixture.collection, {
      getStoredProfile: async () => ({ skills: ['React'] })
    }),
    roadmap
  );
});

test('uses only cached canonical resume evidence in Resume Analysis mode', async () => {
  const collection = memoryRoadmaps();
  const text = 'React and Node.js frontend work supported by an actual project.';
  let profileModeCalls = 0;
  let resumeModeCalls = 0;
  const roadmap = await generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, {
    ...profileInput,
    evidenceMode: 'resume'
  }, {
    findJob: async () => null,
    analyzeJobDescription: async () => jdAnalysis,
    getStudentProfile: async () => { profileModeCalls += 1; throw new Error('Profile skills must not be read.'); },
    getStoredProfile: async () => ({
      userId: 'student-1',
      resume: { resumeText: text, sourceHash: resumeTextHash(text), parseStatus: 'READY' }
    }),
    ensureResumeAnalysis: async (profile) => {
      resumeModeCalls += 1;
      assert.equal(profile.resume.resumeText, text);
      return { ...profile, resumeAnalysis: { status: 'READY', resumeHash: resumeTextHash(text), skills: ['Node.js'], tools: [], technologies: ['Node.js'], frameworks: [], projects: [] } };
    },
    getRoadmaps: async () => collection,
    generateJson: async (prompt) => {
      assert.match(prompt, /"Node\.js"/);
      return generated(2, ['React']);
    }
  });

  assert.equal(roadmap.evidenceMode, 'resume');
  assert.deepEqual(roadmap.skillMatch.preferredMatched, ['Node.js']);
  assert.equal(profileModeCalls, 0);
  assert.equal(resumeModeCalls, 1);
});

test('rejects missing parsed resume evidence without falling back to profile skills', async () => {
  const fixture = profileModeOptions();
  let called = false;
  fixture.options.getStoredProfile = async () => ({ userId: 'student-1', resume: { originalName: 'old.pdf' } });
  fixture.options.generateJson = async () => { called = true; return generated(); };
  await assert.rejects(
    () => generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, { ...profileInput, evidenceMode: 'resume' }, fixture.options),
    { code: 'RESUME_UNAVAILABLE', statusCode: 409 }
  );
  assert.equal(called, false);
});

test('rejects empty evidence instead of treating missing evidence as zero proficiency', async () => {
  const fixture = profileModeOptions({ skills: [] });
  await assert.rejects(
    () => generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, profileInput, fixture.options),
    { code: 'ROADMAP_EVIDENCE_EMPTY', statusCode: 409 }
  );
  assert.equal(fixture.counts.aiCalls, 0);
});

test('rejects missing and too-short job descriptions before Gemini generation', async () => {
  const fixture = profileModeOptions();
  let analysisCalls = 0;
  fixture.options.analyzeJobDescription = async () => { analysisCalls += 1; return jdAnalysis; };
  await assert.rejects(
    () => generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, { ...profileInput, jobDescription: '' }, fixture.options),
    { code: 'ROADMAP_INVALID', statusCode: 400 }
  );
  await assert.rejects(
    () => generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, { ...profileInput, jobDescription: 'Too short' }, fixture.options),
    { code: 'JD_DESCRIPTION_TOO_SHORT', statusCode: 400 }
  );
  assert.equal(analysisCalls, 0);
});

test('retries one invalid structured Gemini response, then fails without persisting invalid output', async () => {
  const invalid = profileModeOptions();
  const prompts = [];
  invalid.options.generateJson = async (prompt) => {
    prompts.push(prompt);
    return { ...generated(), unexpected: true };
  };
  await assert.rejects(async () => {
    try {
      await generateCareerRoadmap({ id: 'student-invalid-output', role: 'STUDENT' }, profileInput, invalid.options);
    } catch (error) {
      assert.equal(error.code, 'ROADMAP_AI_INVALID');
      assert.equal(error.statusCode, 502);
      assert.equal(error.diagnostic.stage, 'roadmap-output-validation');
      assert.equal(error.diagnostic.path, 'roadmap');
      assert.match(error.diagnostic.actual, /unexpected field unexpected/);
      throw error;
    }
  });
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /previous response did not pass validation/);
  assert.equal(invalid.collection.records.length, 0);

  const repaired = profileModeOptions();
  let repairCalls = 0;
  repaired.options.generateJson = async () => {
    repairCalls += 1;
    return repairCalls === 1 ? { ...generated(), weeklyPlan: [] } : generated();
  };
  const roadmap = await generateCareerRoadmap({ id: 'student-repaired', role: 'STUDENT' }, profileInput, repaired.options);
  assert.ok(roadmap.id);
  assert.equal(repairCalls, 2);
  assert.equal(repaired.collection.records.length, 1);
});

test('rejects wrong response types, unsupported skill enums, and missing fields', async () => {
  const cases = [
    { mutate: (value) => { value.weeklyPlan[0].tasks[0].estimatedHours = '2'; }, path: 'weeklyPlan[0].tasks[0].estimatedHours', actual: /expected a number/ },
    { mutate: (value) => { value.weeklyPlan[0].tasks[0].skill = 'Unrelated Platform'; }, path: 'weeklyPlan[0].tasks[0].skill', actual: /outside the JD requirements/ },
    { mutate: (value) => { delete value.technicalQuestions[0].answer; }, path: 'technicalQuestions[0]', actual: /missing required field answer/ }
  ];
  for (const { mutate, path, actual } of cases) {
    const fixture = profileModeOptions();
    fixture.options.generateJson = async () => {
      const response = generated();
      mutate(response);
      return response;
    };
    await assert.rejects(
      () => generateCareerRoadmap({ id: `student-invalid-${path.source}`, role: 'STUDENT' }, profileInput, fixture.options),
      (error) => error.code === 'ROADMAP_AI_INVALID'
        && error.diagnostic.path === path
        && actual.test(error.diagnostic.actual)
    );
    assert.equal(fixture.collection.records.length, 0);
  }
});

test('accepts intentionally empty optional interview and certification arrays', async () => {
  const fixture = profileModeOptions();
  fixture.options.generateJson = async () => ({
    ...generated(),
    hrQuestions: [],
    dsaTopics: [],
    certificationAdvice: []
  });
  const roadmap = await generateCareerRoadmap({ id: 'student-empty-optional', role: 'STUDENT' }, profileInput, fixture.options);
  assert.deepEqual(roadmap.hrQuestions, []);
  assert.deepEqual(roadmap.dsaTopics, []);
  assert.deepEqual(roadmap.certificationRecommendations, []);
});

test('reports exact interview-array cardinality and leaves invalid output unpersisted', async () => {
  const fixture = profileModeOptions();
  fixture.options.generateJson = async () => ({
    ...generated(),
    technicalQuestions: generated().technicalQuestions.slice(0, 2)
  });
  await assert.rejects(
    () => generateCareerRoadmap({ id: 'student-short-interview', role: 'STUDENT' }, profileInput, fixture.options),
    (error) => error.code === 'ROADMAP_AI_INVALID'
      && error.diagnostic.stage === 'roadmap-output-validation'
      && error.diagnostic.path === 'technicalQuestions'
      && error.diagnostic.actual === 'array containing 2 items'
  );
  assert.equal(fixture.collection.records.length, 0);
});

test('maps safety-blocked, timed-out, and API-failed Gemini responses without persisting', async () => {
  const blocked = profileModeOptions();
  blocked.options.generateJson = async () => { const error = new Error('blocked'); error.code = 'GEMINI_SAFETY_BLOCKED'; throw error; };
  await assert.rejects(
    () => generateCareerRoadmap({ id: 'student-blocked', role: 'STUDENT' }, profileInput, blocked.options),
    { code: 'ROADMAP_AI_BLOCKED', statusCode: 422 }
  );

  const unavailable = profileModeOptions();
  unavailable.options.generateJson = async () => { throw new Error('timeout'); };
  await assert.rejects(
    () => generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, profileInput, unavailable.options),
    { code: 'ROADMAP_AI_UNAVAILABLE', statusCode: 503 }
  );

  const rateLimited = profileModeOptions();
  rateLimited.options.generateJson = async () => { throw new Error('Gemini API returned 429.'); };
  await assert.rejects(
    () => generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, profileInput, rateLimited.options),
    { code: 'ROADMAP_AI_RATE_LIMITED', statusCode: 429 }
  );
  assert.equal(blocked.collection.records.length, 0);
  assert.equal(unavailable.collection.records.length, 0);
  assert.equal(rateLimited.collection.records.length, 0);
});

test('reuses an identical generation without a repeated Gemini call', async () => {
  const fixture = profileModeOptions();
  const first = await generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, profileInput, fixture.options);
  const second = await generateCareerRoadmap({ id: 'student-1', role: 'STUDENT' }, profileInput, fixture.options);
  assert.equal(first.id, second.id);
  assert.equal(fixture.counts.aiCalls, 1);
  assert.equal(fixture.collection.records.length, 1);
});

test('surfaces MongoDB roadmap persistence failures without a success-shaped response', async () => {
  const fixture = profileModeOptions();
  fixture.collection.insertOne = async () => { throw new Error('MongoDB write failed'); };
  await assert.rejects(
    () => generateCareerRoadmap({ id: 'student-write-failure', role: 'STUDENT' }, profileInput, fixture.options),
    /MongoDB write failed/
  );
});

test('coalesces simultaneous identical generation requests', async () => {
  const fixture = profileModeOptions();
  let aiCalls = 0;
  fixture.options.generateJson = async () => {
    aiCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return generated();
  };
  const results = await Promise.all([
    generateCareerRoadmap({ id: 'student-race', role: 'STUDENT' }, profileInput, fixture.options),
    generateCareerRoadmap({ id: 'student-race', role: 'STUDENT' }, profileInput, fixture.options)
  ]);
  assert.equal(results[0].id, results[1].id);
  assert.equal(aiCalls, 1);
  assert.equal(fixture.collection.records.length, 1);
});

test('enforces roadmap ownership for reads and task updates', async () => {
  const record = {
    _id: roadmapId,
    userId: 'student-1',
    evidenceMode: 'profile',
    sourceVersion: 'same',
    jdHash: 'same-jd',
    target: { jobId: null },
    weeklyPlan: [{ week: 1, objective: 'Goal', tasks: [{ id: taskId, title: 'Task', completed: false }] }]
  };
  const collection = memoryRoadmaps([record]);
  const updated = await completeRoadmapTask('student-1', roadmapId, taskId, true, collection);
  assert.equal(updated.weeklyPlan[0].tasks[0].completed, true);
  await assert.rejects(
    () => completeRoadmapTask('student-2', roadmapId, taskId, false, collection),
    { code: 'ROADMAP_NOT_FOUND', statusCode: 404 }
  );
  await assert.rejects(
    () => getOwnedCareerRoadmap('student-2', roadmapId, collection, { getStoredProfile: async () => ({ skills: ['React'] }) }),
    { code: 'ROADMAP_NOT_FOUND', statusCode: 404 }
  );
});

test('detects stale roadmaps when profile evidence changes', async () => {
  const record = {
    _id: roadmapId,
    userId: 'student-1',
    evidenceMode: 'profile',
    sourceVersion: 'old-profile-version',
    jdHash: 'same-jd',
    target: { jobId: null }
  };
  const result = await getOwnedCareerRoadmap('student-1', roadmapId, memoryRoadmaps([record]), {
    getStoredProfile: async () => ({ skills: ['React'] })
  });
  assert.equal(result.stale, true);
});

test('detects stale roadmaps when a saved target job description changes', async () => {
  const text = 'Existing parsed resume data for this role.';
  const record = {
    _id: roadmapId,
    userId: 'student-1',
    evidenceMode: 'resume',
    sourceVersion: 'resume-version',
    jdHash: 'prior-jd-hash',
    target: { jobId: 'job-1' }
  };
  const result = await getOwnedCareerRoadmap('student-1', roadmapId, memoryRoadmaps([record]), {
    getStoredProfile: async () => ({ resume: { resumeText: text, sourceHash: 'resume-version', parseStatus: 'READY' } }),
    findJob: async () => ({
      jobStatus: 'PUBLISHED',
      status: 'active',
      jobDescription: 'A new detailed job description that has changed since the saved roadmap was generated.'
    })
  });
  assert.equal(result.stale, true);
});

test('validates catalog links, exposes unknown price honestly, and saves student-owned progress', async () => {
  assert.throws(() => validateResourceCatalog([{
    id: 'unsafe',
    title: 'Unsafe link',
    provider: 'Example',
    skills: ['React'],
    url: 'javascript:alert(1)',
    sourceUrl: 'javascript:alert(1)',
    sourceVerifiedAt: '2026-01-01'
  }]), { code: 'RESOURCE_CATALOG_INVALID' });
  assert.equal(validateResourceCatalog([{
    id: 'pending-candidate',
    title: 'Pending candidate',
    provider: 'Udemy',
    skills: ['React'],
    url: 'https://www.udemy.com/course/pending-candidate/',
    sourceUrl: 'https://www.udemy.com/course/pending-candidate/',
    sourceVerifiedAt: null,
    sourceVerificationStatus: 'UNVERIFIED_CANDIDATE',
    priceStatus: 'UNVERIFIED',
    price: null
  }]), true);
  assert.throws(() => validateResourceCatalog([{
    id: 'bad-verification-state',
    title: 'Bad verification state',
    provider: 'Udemy',
    skills: ['React'],
    url: 'https://www.udemy.com/course/valid/',
    sourceUrl: 'https://www.udemy.com/course/valid/',
    sourceVerifiedAt: '2026-01-01',
    sourceVerificationStatus: 'MADE_UP',
    priceStatus: 'UNVERIFIED',
    price: null
  }]), { code: 'RESOURCE_CATALOG_INVALID' });
  const progress = [];
  const collection = {
    find(query) { return { async toArray() { return progress.filter((item) => item.userId === query.userId && item.resourceType === query.resourceType); } }; },
    async updateOne(filter, update) {
      const existing = progress.find((item) => item.userId === filter.userId && item.resourceType === filter.resourceType && item.resourceId === filter.resourceId);
      if (existing) Object.assign(existing, update.$set);
      else progress.push({ ...update.$set, ...update.$setOnInsert });
    }
  };
  const allCatalogCourses = await listResourceCatalog('student-1', 'courses', {}, collection);
  assert.equal(allCatalogCourses.length, 30);
  const mongoAliasCourses = await listResourceCatalog('student-1', 'courses', { skill: 'Mongo' }, collection);
  assert.ok(mongoAliasCourses.some((course) => course.id === 'udemy-mern-fullstack-guide'));
  const courses = await listResourceCatalog('student-1', 'courses', { budget: 'UNVERIFIED' }, collection);
  assert.ok(courses.length > 0);
  assert.equal(courses.every((course) => course.priceStatus === 'UNVERIFIED' && course.price === null), true);
  const freeCourses = await listResourceCatalog('student-1', 'courses', { budget: 'FREE' }, collection);
  assert.ok(freeCourses.length > 0);
  assert.equal(freeCourses.every((course) => course.priceStatus === 'FREE' && course.price === null), true);
  const udemyCourses = await listResourceCatalog('student-1', 'courses', { provider: 'udemy' }, collection);
  assert.ok(udemyCourses.length > 10);
  assert.equal(udemyCourses.every((course) => course.provider === 'Udemy'), true);
  const postgresCourses = await listResourceCatalog('student-1', 'courses', { provider: 'Udemy', skill: 'PostgreSQL' }, collection);
  assert.ok(postgresCourses.length > 0);
  assert.equal(postgresCourses.every((course) => course.provider === 'Udemy'
    && course.skills.some((skill) => skillsMatch(skill, 'PostgreSQL'))), true);
  const allLevelsCourses = await listResourceCatalog('student-1', 'courses', { difficulty: 'All Levels' }, collection);
  assert.ok(allLevelsCourses.length > 0);
  assert.equal(allLevelsCourses.every((course) => course.difficulty === 'All Levels'), true);
  const resourceId = 'the-odin-project-foundations';
  const readStatus = async (userId) =>
    (await listResourceCatalog(userId, 'courses', {}, collection)).find((course) => course.id === resourceId).progress;
  assert.equal(await readStatus('student-1'), null);
  for (const status of ['saved', 'in_progress', 'completed']) {
    await saveResourceProgress('student-1', 'courses', resourceId, { status }, collection);
    assert.equal(await readStatus('student-1'), status);
    assert.equal(await readStatus('student-2'), null);
  }
  assert.equal(progress.length, 1);
});

test('keeps verified Udemy listing URLs, unverified metadata, and certification records separate', () => {
  const udemyCourses = courseCatalog.filter((course) => course.provider === 'Udemy');
  assert.equal(udemyCourses.length, 26);
  assert.equal(new Set(courseCatalog.map((course) => course.id)).size, courseCatalog.length);
  assert.equal(validateResourceCatalog(courseCatalog), true);
  assert.equal(udemyCourses.every((course) => course.url.startsWith('https://www.udemy.com/course/')), true);
  assert.equal(udemyCourses.every((course) => ['VERIFIED_PAGE', 'VERIFIED_LISTING_URL'].includes(course.sourceVerificationStatus)), true);
  assert.equal(udemyCourses.every((course) => Number.isFinite(Date.parse(course.sourceVerifiedAt))), true);
  assert.equal(udemyCourses.every((course) => course.priceStatus === 'UNVERIFIED' && course.price === null), true);
  assert.equal(udemyCourses.every((course) => course.certificateStatus === 'UNVERIFIED'), true);
  assert.equal(udemyCourses.some((course) => course.title.includes('MERN')), true);
  assert.equal(udemyCourses.some((course) => course.skills.includes('Data Structures and Algorithms')), true);
  assert.equal(certificationCatalog.length, 2);
  assert.equal(certificationCatalog.some((certification) => udemyCourses.some((course) => course.id === certification.id)), false);
});

test('ranks course recommendations against selected-evidence JD skill gaps and avoids duplicates', () => {
  const target = {
    role: 'Full Stack Developer',
    jobDescription: 'Build React applications with Node.js, Express.js, MongoDB, PostgreSQL, and Git.'
  };
  const preferences = { budget: 'ANY', difficulty: 'ANY', hoursPerWeek: 8 };
  const fullStackRecommendations = __test.recommendedResources(
    courseCatalog,
    ['React', 'Node.js', 'Express.js', 'MongoDB', 'PostgreSQL', 'Git'],
    target,
    preferences,
    'course',
    4
  );
  assert.ok(fullStackRecommendations.length <= 12);
  assert.equal(new Set(fullStackRecommendations.map((course) => course.id)).size, fullStackRecommendations.length);
  assert.equal(fullStackRecommendations[0].id, 'udemy-mern-fullstack-guide');
  assert.ok(fullStackRecommendations[0].matchedSkills.length >= 4);
  assert.equal(fullStackRecommendations.every((course) => course.matchedSkills.every((skill) =>
    ['React', 'Node.js', 'Express.js', 'MongoDB', 'PostgreSQL', 'Git'].includes(skill))), true);

  const pythonRecommendations = __test.recommendedResources(
    courseCatalog,
    ['Python'],
    { role: 'Data Analyst', jobDescription: 'Analyze datasets with Python, Pandas, and visualization.' },
    preferences,
    'course',
    4
  );
  assert.equal(pythonRecommendations[0].id, 'udemy-python-pro-bootcamp');
  assert.ok(pythonRecommendations.some((course) => course.id === 'udemy-data-analysis-pandas-python'));

  const dsaRecommendations = __test.recommendedResources(
    courseCatalog,
    ['DSA'],
    { role: 'Software Engineer', jobDescription: 'Prepare for data structures and algorithms interviews.' },
    preferences,
    'course',
    4
  );
  assert.ok(dsaRecommendations.some((course) => course.id === 'udemy-coding-interview-dsa'
    && course.matchedSkills.includes('Data Structures and Algorithms')));
});

test('industry recommendations rank role skills, include related topics, and only return verified Udemy records', () => {
  const fullStackRole = {
    id: 'full-stack-developer',
    title: 'Full Stack Developer',
    domain: { id: 'software-and-it', label: 'Software and IT' },
    requiredSkills: ['React', 'Node.js', 'Express.js', 'MongoDB'],
    recommendedTopics: ['REST API design']
  };
  const relatedRole = {
    id: 'embedded-systems-engineer',
    title: 'Embedded Systems Engineer',
    domain: { id: 'electronics-and-embedded-systems', label: 'Electronics and Embedded Systems' },
    requiredSkills: ['C++', 'Embedded Systems'],
    recommendedTopics: ['Python']
  };
  const catalog = [
    ...courseCatalog,
    {
      ...courseCatalog.find((course) => course.id === 'udemy-python-pro-bootcamp'),
      id: 'unverified-python-course',
      sourceVerificationStatus: 'UNVERIFIED_CANDIDATE'
    }
  ];

  const fullStackCourses = recommendIndustryCourses(catalog, [fullStackRole], fullStackRole, 'Computer Science and Engineering');
  assert.equal(fullStackCourses[0].id, 'udemy-mern-fullstack-guide');
  assert.equal(fullStackCourses[0].relevance, 'JOB_ROLE_RECOMMENDED');
  assert.match(fullStackCourses[0].reason, /React|Node\.js|MongoDB/);
  assert.match(fullStackCourses[0].reason, /Full Stack Developer/);
  assert.equal(new Set(fullStackCourses.map((course) => course.id)).size, fullStackCourses.length);
  assert.equal(fullStackCourses.some((course) => course.id === 'unverified-python-course'), false);

  const branchCourses = recommendIndustryCourses(courseCatalog, [relatedRole], null, 'Electronics and Computer Engineering');
  const pythonCourse = branchCourses.find((course) => course.id === 'udemy-python-pro-bootcamp');
  assert.equal(pythonCourse?.relevance, 'RELATED_DOMAIN');
  assert.match(pythonCourse?.reason || '', /Python/);
  assert.match(pythonCourse?.reason || '', /Electronics and Embedded Systems/);
  assert.equal(branchCourses.every((course) => course.provider === 'Udemy'
    && ['VERIFIED_PAGE', 'VERIFIED_LISTING_URL'].includes(course.sourceVerificationStatus)), true);
});

test('industry skill matching keeps CI/CD intact and expands slash and or alternatives', () => {
  const cloudRole = initialIndustryJobRoles.find((role) => role.id === 'cloud-platform-engineer');
  const githubActions = courseCatalog.find((course) => course.id === 'udemy-github-actions-complete-guide');
  const cloudCourses = recommendIndustryCourses(courseCatalog, [cloudRole], cloudRole);
  assert.ok(cloudCourses.find((course) => course.id === githubActions.id)?.matchedSkills.includes('CI/CD'));

  const role = { title: 'Audit role', requiredSkills: ['ci / cd/MATLAB/Simulink or Python'], recommendedTopics: [] };
  const variants = ['CI', 'CD', 'CI/CD', 'MATLAB', 'Simulink', 'Python'].map((skill) =>
    ({ ...githubActions, id: skill, skills: [skill], roleKeywords: [] }));
  const matches = recommendIndustryCourses(variants, [role], role);
  assert.deepEqual(matches.map((item) => item.id).sort(), ['CI/CD', 'MATLAB', 'Python', 'Simulink']);
  for (const item of matches) assert.deepEqual(item.matchedSkills, [item.id]);
});

test('verified course catalog covers every configured branch and exposes supported Udemy metadata', () => {
  assert.equal(validateResourceCatalog(courseCatalog), true);

  const branchIds = [...new Set(initialBranchDomainMappings.map(({ branchId }) => branchId))];
  for (const branchId of branchIds) {
    const permittedDomainIds = new Set(initialBranchDomainMappings
      .filter((mapping) => mapping.branchId === branchId)
      .map((mapping) => mapping.domainId));
    const roles = initialIndustryJobRoles.filter((role) => permittedDomainIds.has(role.domainId));
    assert.ok(roles.length > 0, `${branchId} must have configured job roles`);
    assert.ok(recommendIndustryCourses(courseCatalog, roles, null, branchId).length > 0,
      `${branchId} must have at least one verified course recommendation`);
  }

  const powerSystemsRole = initialIndustryJobRoles.find((role) => role.id === 'power-systems-engineer');
  const electricalRecommendations = recommendIndustryCourses(courseCatalog, [powerSystemsRole], powerSystemsRole, 'Electrical Engineering');
  const matlabCourse = electricalRecommendations.find((course) => course.id === 'udemy-matlab-simulink-electrical-engineering');
  assert.ok(matlabCourse?.matchedSkills.includes('MATLAB'));
  assert.ok(matlabCourse?.instructor);
  assert.match(matlabCourse?.thumbnailUrl || '', /^https:\/\/img-c\.udemycdn\.com\//);
});

test('diagnoses empty and populated recommendation catalogs with exact candidate exclusions', () => {
  const target = { role: 'Full Stack Developer', jobDescription: 'Full Stack Developer role.' };
  const preferences = { budget: 'FREE', difficulty: 'Beginner', hoursPerWeek: 6 };
  const empty = __test.recommendationResult([], ['React'], target, preferences, 'course');
  assert.deepEqual(empty.recommendations, []);
  assert.deepEqual(empty.diagnostics.counts, {
    afterRelevance: 0,
    afterBudgetPreference: 0,
    afterDifficultyPreference: 0,
    returned: 0
  });

  const populated = __test.recommendationResult(
    courseCatalog,
    ['React', 'Node', 'Express', 'Mongo'],
    target,
    preferences,
    'course'
  );
  assert.equal(populated.diagnostics.totalCatalogEntries, courseCatalog.length);
  assert.equal(populated.diagnostics.activeCatalogEntries, courseCatalog.length);
  assert.equal(populated.diagnostics.validCatalogEntries, courseCatalog.length);
  assert.ok(populated.diagnostics.counts.afterRelevance > 0);
  assert.ok(populated.recommendations.some((course) => course.matchedSkills.includes('MongoDB')));
  assert.ok(populated.diagnostics.normalizedCatalogSkillTags.includes('javascript'));
});

test('matches courses covering one or more gaps and ranks high-priority coverage first', () => {
  const catalog = [
    { id: 'low-priority', title: 'Node and Express', skills: ['Node.js', 'Express.js'], roleKeywords: [], priceStatus: 'FREE', difficulty: 'Beginner' },
    { id: 'high-priority', title: 'React', skills: ['React'], roleKeywords: [], priceStatus: 'UNVERIFIED', difficulty: 'Unverified' },
    { id: 'multi-gap', title: 'React and Node', skills: ['React', 'Node.js'], roleKeywords: [], priceStatus: 'UNVERIFIED', difficulty: 'Unverified' },
    { id: 'unrelated', title: 'Python', skills: ['Python'], roleKeywords: [], priceStatus: 'FREE', difficulty: 'Beginner' }
  ];
  const result = __test.recommendationResult(catalog, [
    { skill: 'React.js', priority: 'High' },
    { skill: 'Node', priority: 'Medium' },
    { skill: 'Express', priority: 'Medium' }
  ], { role: 'Developer', jobDescription: 'Build applications.' }, {
    budget: 'ANY',
    difficulty: 'ANY'
  }, 'course');

  assert.deepEqual(result.recommendations.map((course) => course.id), ['multi-gap', 'high-priority', 'low-priority']);
  assert.deepEqual(result.diagnostics.exclusions.find((item) => item.id === 'unrelated').reasons, ['no-relevant-skill-gap-match']);
});

test('keeps relevant courses with missing metadata and ranks budget and difficulty preferences', () => {
  const catalog = [
    { id: 'unknown', title: 'React fundamentals', skills: ['React'], roleKeywords: [], priceStatus: 'UNVERIFIED', difficulty: 'Unverified' },
    { id: 'missing-optional', title: 'React basics', provider: 'Provider', skills: ['React'], roleKeywords: [], url: 'https://example.com/course', sourceUrl: 'https://example.com/course', sourceVerifiedAt: '2026-01-01' },
    { id: 'paid', title: 'React advanced', skills: ['React'], roleKeywords: [], priceStatus: 'PAID', difficulty: 'Advanced' }
  ];
  assert.equal(validateResourceCatalog([catalog[1]]), true);
  const result = __test.recommendationResult(catalog, ['React'], { role: 'Developer', jobDescription: '' }, {
    budget: 'FREE',
    difficulty: 'Beginner'
  }, 'course');

  assert.deepEqual(new Set(result.recommendations.map((course) => course.id)), new Set(['unknown', 'missing-optional', 'paid']));
  assert.equal(result.diagnostics.counts.afterRelevance, 3);
  assert.equal(result.diagnostics.counts.afterBudgetPreference, 3);
  assert.equal(result.diagnostics.counts.afterDifficultyPreference, 3);
  assert.ok(result.recommendations.findIndex((course) => course.id === 'paid')
    > result.recommendations.findIndex((course) => course.id === 'missing-optional'));
});

test('explicit catalog filters retain missing optional metadata but exclude known conflicts', () => {
  const filters = { skill: 'React.js', provider: 'example', budget: 'FREE', difficulty: 'Beginner' };
  assert.equal(__test.catalogItemMatchesFilters({
    skills: ['React'],
    provider: 'Example Provider'
  }, filters), true);
  assert.equal(__test.catalogItemMatchesFilters({
    skills: ['React'],
    provider: 'Example Provider',
    priceStatus: 'PAID',
    difficulty: 'Advanced'
  }, filters), false);
});

test('uses target-role resources when no skill gaps are identified, without unrelated courses', () => {
  const target = {
    role: 'Full Stack Developer',
    jobDescription: 'Prepare for a Full Stack Developer opportunity.'
  };
  const recommendations = __test.recommendedResources(courseCatalog, [], target, {
    budget: 'ANY',
    difficulty: 'ANY'
  }, 'course');

  assert.ok(recommendations.length > 0);
  assert.ok(recommendations.some((course) => course.id === 'udemy-mern-fullstack-guide'));
  assert.equal(recommendations.some((course) => course.id === 'udemy-python-pro-bootcamp'), false);
});

test('returns real catalog matches for a Full Stack Developer JD skill profile', () => {
  const result = __test.recommendationResult(courseCatalog, [
    { skill: 'React.js', priority: 'High' },
    { skill: 'Node', priority: 'High' },
    { skill: 'Express', priority: 'Medium' },
    { skill: 'Mongo', priority: 'Medium' },
    { skill: 'JavaScript', priority: 'Medium' },
    { skill: 'SQL', priority: 'Medium' }
  ], {
    role: 'Full Stack Developer',
    jobDescription: 'Build a full stack product using React, JavaScript, Node.js, Express, MongoDB and SQL.'
  }, {
    budget: 'ANY',
    difficulty: 'ANY'
  }, 'course');

  assert.ok(result.recommendations.length > 0);
  assert.equal(result.recommendations[0].id, 'udemy-mern-fullstack-guide');
  assert.deepEqual(result.recommendations[0].matchedSkills, ['React', 'Node.js', 'Express.js', 'MongoDB']);
});

test('does not discard Full Stack backend courses for free and beginner preferences', () => {
  const result = __test.recommendationResult(courseCatalog, ['Node.js', 'Express.js', 'MongoDB'], {
    role: 'Full Stack Developer',
    jobDescription: 'Build APIs with Node.js, Express.js and MongoDB.'
  }, {
    budget: 'FREE',
    difficulty: 'Beginner'
  }, 'course');

  assert.deepEqual(result.diagnostics.counts, {
    afterRelevance: 4,
    afterBudgetPreference: 4,
    afterDifficultyPreference: 4,
    returned: 4
  });
  assert.ok(result.recommendations.some((course) => course.id === 'udemy-mern-fullstack-guide'));
});

test('roadmap generation response carries real Full Stack Developer course records', async () => {
  const fullStackAnalysis = {
    requiredSkills: ['React', 'JavaScript', 'Node.js', 'Express.js', 'MongoDB', 'SQL'],
    preferredSkills: [],
    tools: [],
    technologies: ['React', 'JavaScript', 'Node.js', 'Express.js', 'MongoDB', 'SQL'],
    frameworks: ['React', 'Express.js'],
    responsibilities: ['Build and maintain full stack applications'],
    roleKeywords: ['Full Stack Developer'],
    sourceHash: 'full-stack-test-jd'
  };
  const fullStackDescription = 'Full Stack Developer to build React and JavaScript applications with Node.js, Express.js, MongoDB and SQL.';
  const preferences = { budget: 'FREE', difficulty: 'Beginner', hoursPerWeek: 6 };
  const expectedCourses = __test.recommendedResources(
    courseCatalog,
    fullStackAnalysis.requiredSkills,
    { role: 'Full Stack Developer', jobDescription: fullStackDescription },
    preferences,
    'course',
    2
  );
  const raw = {
    targetRole: 'Full Stack Developer',
    jdSummary: 'Build a full stack application using the listed web technologies.',
    weeklyPlan: [1, 2].map((week) => ({
      week,
      objective: `Build full stack capability, week ${week}.`,
      tasks: [
        { title: 'Study React', description: 'Review component fundamentals.', skill: 'React', estimatedHours: 2 },
        { title: 'Practice Node.js', description: 'Implement a small API exercise.', skill: 'Node.js', estimatedHours: 2 }
      ]
    })),
    technicalQuestions: [1, 2, 3].map((number) => ({
      question: `Full stack question ${number}?`,
      answer: 'Explain the relevant design and implementation choices.',
      explanation: 'Relate the answer to the stated JD skills.',
      relatedSkills: ['React']
    })),
    hrQuestions: [],
    dsaTopics: [],
    practicalExercises: [{
      title: 'Full stack feature',
      description: 'Implement and test a small frontend-to-API workflow.',
      relatedSkills: ['React', 'Node.js'],
      estimatedHours: 5
    }],
    courseAdvice: expectedCourses.map((course) => ({
      catalogId: course.id,
      reason: 'Covers one or more required full stack skills.',
      relatedSkills: course.matchedSkills
    })),
    certificationAdvice: []
  };
  const collection = memoryRoadmaps();
  const roadmap = await generateCareerRoadmap({ id: 'student-api-test', role: 'STUDENT' }, {
    jobDescription: fullStackDescription,
    targetRole: 'Full Stack Developer',
    evidenceMode: 'profile',
    weeks: 2,
    preferences
  }, {
    findJob: async () => null,
    analyzeJobDescription: async () => fullStackAnalysis,
    getStudentProfile: async () => ({ skills: ['Python'] }),
    getRoadmaps: async () => collection,
    generateJson: async () => raw
  });

  assert.ok(roadmap.courseRecommendations.length > 0);
  assert.equal(roadmap.courseRecommendations[0].id, 'udemy-mern-fullstack-guide');
  assert.equal(roadmap.courseRecommendations.every((course) => course.matchedSkills.length > 0), true);
  assert.equal(roadmap.courseRecommendations.every((course) => course.url.startsWith('https://')), true);
});

test('includes curated API testing and verified AWS cloud fundamentals courses', () => {
  const apiTesting = __test.recommendedResources(courseCatalog, ['API test'], {
    role: 'QA Engineer',
    jobDescription: 'Test APIs and software behavior.'
  }, { budget: 'ANY', difficulty: 'ANY' }, 'course');
  const cloud = __test.recommendedResources(courseCatalog, ['cloud fundamentals'], {
    role: 'Cloud Engineer',
    jobDescription: 'Develop foundational understanding of AWS cloud services.'
  }, { budget: 'ANY', difficulty: 'ANY' }, 'course');

  assert.ok(apiTesting.some((course) => course.id === 'udemy-postman-api-testing'));
  assert.ok(cloud.some((course) => course.id === 'aws-cloud-essentials-learning-plan'));
  assert.equal(cloud.find((course) => course.id === 'aws-cloud-essentials-learning-plan')?.priceStatus, 'UNVERIFIED');
});

test('tracks certification progress without claiming external credential verification', async () => {
  const progress = [];
  const collection = {
    async updateOne(_filter, update) { progress.push(update.$set); }
  };
  const result = await saveResourceProgress('student-1', 'certifications', 'aws-certified-cloud-practitioner', { status: 'obtained' }, collection);
  assert.equal(result.status, 'obtained');
  assert.equal(progress[0].status, 'obtained');
});

test('limits repeated roadmap generation requests per authenticated student', () => {
  let passed = 0;
  let statusCode = 0;
  let responseHeaders = {};
  const response = {
    set(name, value) { responseHeaders[name] = value; return this; },
    status(value) { statusCode = value; return this; },
    json(body) { this.body = body; return this; }
  };
  const request = { user: { id: 'roadmap-rate-limit-test-user' } };
  for (let index = 0; index < 4; index += 1) {
    roadmapGenerationLimit(request, response, () => { passed += 1; });
  }
  roadmapGenerationLimit(request, response, () => { passed += 1; });
  assert.equal(passed, 4);
  assert.equal(statusCode, 429);
  assert.equal(response.body.error.code, 'ROADMAP_RATE_LIMITED');
  assert.ok(Number(responseHeaders['Retry-After']) > 0);
});
