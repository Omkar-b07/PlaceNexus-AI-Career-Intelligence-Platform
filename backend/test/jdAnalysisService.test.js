import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeJobDescription, jobDescriptionHash, normalizeJdAnalysis } from '../src/services/jdAnalysisService.js';
import { JD_MATCH_WEIGHTS, matchStudentToJd } from '../src/services/jdMatchingService.js';
import { normalizeOnCampusJob } from '../src/services/jobService.js';

const description = 'Build web applications with React, Node.js, MongoDB and REST APIs. Docker and AWS are preferred for this software engineering role.';
const extraction = {
  requiredSkills: ['ReactJS', 'node js', 'MongoDB', 'REST APIs', 'Java'],
  preferredSkills: ['Docker', 'AWS', 'JavaScript'],
  tools: ['Docker'], technologies: ['React', 'Node.js', 'MongoDB', 'AWS'], frameworks: ['React'],
  responsibilities: ['Build web applications'], roleKeywords: ['Software Engineer']
};
const displayedRoadmapDescription = `A Full Stack Developer builds and maintains both the client-side (front end) and server-side (back end) of web applications. Responsibilities include designing user interfaces, writing RESTful APIs, managing databases, and handling deployment in agile environments.  Key Responsibilities • End-to-End Development: Design and build complete web features from database schema to user interface. • API & Server Logic: Create and integrate RESTful or GraphQL APIs using backend runtimes. • Database Management: Write and optimize queries for SQL and NoSQL databases. • Testing & Debugging: Perform unit testing, troubleshoot performance issues, and ensure security best practices. • Collaboration: Work with cross-functional teams using Git and Agile/Scrum methodologies.  Core Technical Skills  • Front End: HTML5, CSS3, JavaScript (ES6+), and frameworks like React, Angular, or Vue.js. • Back End: Node.js, Python, Java, Ruby, or .NET. • Databases: PostgreSQL, MySQL, MongoDB, or Redis. • DevOps & Cloud: AWS, GCP, Azure, Docker, Kubernetes, and CI/CD pipelines.`;

test('validates, normalizes, and separates supported JD extraction entities', async () => {
  let options;
  const analysis = await analyzeJobDescription(description, async (_prompt, _empty, requestOptions) => {
    options = requestOptions;
    return extraction;
  });

  assert.deepEqual(analysis.requiredSkills, ['React', 'Node.js', 'MongoDB', 'REST API', 'Java']);
  assert.deepEqual(analysis.preferredSkills, ['Docker', 'AWS', 'JavaScript']);
  assert.equal(options.responseSchema.type, 'OBJECT');
  assert.deepEqual(options.responseSchema.required, [
    'requiredSkills', 'preferredSkills', 'tools', 'technologies', 'frameworks', 'responsibilities', 'roleKeywords'
  ]);
  assert.equal(options.responseSchema.properties.requiredSkills.items.type, 'STRING');
  assert.equal(analysis.sourceHash, jobDescriptionHash(description));
  assert.ok(analysis.analyzedAt);
});

test('accepts the displayed Career Roadmap JD and preserves its legitimate technical requirements', async () => {
  let prompt;
  const analysis = await analyzeJobDescription(displayedRoadmapDescription, async (receivedPrompt) => {
    prompt = receivedPrompt;
    return {
      ...extraction,
      requiredSkills: [
        { name: 'HTML5' }, ' html ', 'CSS3', 'JavaScript (ES6+)', 'RESTful APIs',
        'GraphQL', 'SQL', 'NoSQL', 'Ruby', '.NET', 'Agile/Scrum', 'Unit Testing',
        'Deployment', 'CI/CD pipelines', 'Git', 'git'
      ]
    };
  });

  assert.match(prompt, /exactly this schema and no additional keys/);
  assert.match(prompt, /Every technical-list item must be a string/);
  assert.deepEqual(analysis.requiredSkills, [
    'HTML', 'CSS', 'JavaScript', 'REST API', 'GraphQL', 'SQL', 'NoSQL', 'Ruby',
    '.NET', 'Agile/Scrum', 'Unit Testing', 'Deployment', 'CI/CD', 'Git'
  ]);
  assert.equal(analysis.sourceHash, jobDescriptionHash(displayedRoadmapDescription));
});

test('normalizes object-form skill entries, whitespace, aliases, case, and duplicates', async () => {
  const analysis = await analyzeJobDescription(description, async () => ({
    ...extraction,
    requiredSkills: [
      { skill: '  nOsQl ' },
      { name: 'RUBY' },
      { label: 'ruby' },
      { value: '  HTML5  ' },
      { skillName: 'html' }
    ]
  }));

  assert.deepEqual(analysis.requiredSkills, ['NoSQL', 'Ruby', 'HTML']);
});

test('fails safely for empty, malformed, and unsupported JD extraction responses', async () => {
  await assert.rejects(() => analyzeJobDescription(''), { code: 'JD_DESCRIPTION_REQUIRED' });
  await assert.rejects(() => analyzeJobDescription(description, async () => ({ requiredSkills: [] })), { code: 'JD_ANALYSIS_INVALID' });
  await assert.rejects(
    () => analyzeJobDescription(description, async () => ({ ...extraction, requiredSkills: ['Uncatalogued Platform'] })),
    { code: 'JD_ANALYSIS_UNSUPPORTED_ENTITY', message: /"Uncatalogued Platform"/ }
  );
  await assert.rejects(
    () => analyzeJobDescription(description, async () => ({ ...extraction, requiredSkills: [{ unsupported: 'React' }] })),
    (error) => error.code === 'JD_ANALYSIS_INVALID'
      && error.diagnostic.path === 'requiredSkills[0]'
      && error.diagnostic.expected === 'skill object with a supported name field'
  );
  await assert.rejects(
    () => analyzeJobDescription(description, async () => ({ ...extraction, requiredSkills: ['React', 42] })),
    (error) => error.code === 'JD_ANALYSIS_INVALID'
      && error.diagnostic.path === 'requiredSkills[1]'
      && error.diagnostic.expected === 'string|skill-object'
      && error.diagnostic.actual === 'number'
  );
  await assert.rejects(
    () => analyzeJobDescription(description, async () => { const error = new Error('malformed'); error.code = 'GEMINI_INVALID_RESPONSE'; error.diagnostic = { stage: 'gemini-json-parse', path: '$', expected: 'valid JSON object', actual: 'malformed JSON response' }; throw error; }, { requestId: 'test-request' }),
    (error) => error.code === 'JD_ANALYSIS_INVALID'
      && error.diagnostic.stage === 'gemini-json-parse'
      && error.diagnostic.path === '$'
      && error.diagnostic.requestId === 'test-request'
  );
  await assert.rejects(() => analyzeJobDescription(description, async () => { throw new Error('network unavailable'); }), { code: 'JD_ANALYSIS_UNAVAILABLE' });
});

test('reports missing JD output fields with precise expected and actual types', () => {
  assert.throws(
    () => normalizeJdAnalysis({ ...extraction, technologies: undefined }, description),
    (error) => error.code === 'JD_ANALYSIS_INVALID'
      && error.diagnostic.path === 'technologies'
      && error.diagnostic.expected === 'array<string|skill-object>'
      && error.diagnostic.actual === 'undefined'
  );
});

test('matches students deterministically with required-primary JD weighting', () => {
  const match = matchStudentToJd({ skills: ['JavaScript', 'nodejs', 'Docker'] }, { requiredSkills: ['Java', 'Node.js'], preferredSkills: ['Docker', 'AWS'] });

  assert.deepEqual(match.requiredMatched, ['Node.js']);
  assert.deepEqual(match.requiredMissing, ['Java']);
  assert.deepEqual(match.preferredMatched, ['Docker']);
  assert.deepEqual(match.preferredMissing, ['AWS']);
  assert.equal(match.matchPercentage, 50);
  assert.deepEqual(JD_MATCH_WEIGHTS, { required: 0.8, preferred: 0.2 });
});

test('uses the only available JD requirement category when required skills are absent', () => {
  const match = matchStudentToJd({ skills: ['AWS'] }, { requiredSkills: [], preferredSkills: ['AWS', 'Docker'] });
  assert.equal(match.matchPercentage, 50);
  assert.equal(match.requiredPercentage, null);
  assert.equal(match.preferredPercentage, 50);
});

test('requires a matching JD source hash when a TPO confirms analysis and marks changed descriptions stale', () => {
  const analysis = { ...normalizeJdAnalysis(extraction, description), sourceHash: jobDescriptionHash(description) };
  const confirmed = normalizeOnCampusJob({ jobDescription: description, jdAnalysis: analysis }, true);
  assert.deepEqual(confirmed.requiredSkills, ['React', 'Node.js', 'MongoDB', 'REST API', 'Java']);
  assert.equal(confirmed.jdAnalysis?.sourceHash, jobDescriptionHash(description));
  assert.throws(() => normalizeOnCampusJob({ jobDescription: `${description} Updated.`, jdAnalysis: analysis }, true), { code: 'JD_ANALYSIS_STALE' });
});
