import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { before, beforeEach, after, mock, test } from 'node:test';
import { MongoClient } from 'mongodb';
import { OAuth2Client } from 'google-auth-library';
import app from '../src/app.js';
import { createPasswordHash, createSession } from '../src/services/authService.js';

// Only the driver is replaced. Requests go through the real token, role, controller and service paths.
const ids = Object.fromEntries(['student', 'blank', 'tpo', 'admin'].map(k => [k, randomUUID()]));
const branch = 'computer-science-engineering', password = randomUUID(), tokens = {};
const rows = { users: [], student_profiles: [], applications: [], jobs: [] };
const env = Object.fromEntries(['AUTH_SECRET', 'MONGODB_URI', 'GOOGLE_CLIENT_ID'].map(k => [k, process.env[k]]));
let server, base, hash;
function matches(doc, filter) {
  return Object.entries(filter).every(([key, v]) => {
    if (key === '$or') return v.some(option => matches(doc, option));
    if (v && typeof v === 'object') return Object.entries(v).every(([op, expected]) => {
      if (op === '$exists') return Object.hasOwn(doc, key) === expected;
      if (op === '$ne') return doc[key] !== expected;
      if (op === '$in') return expected.includes(doc[key] ?? null);
      throw new Error('Unexpected fixture query ' + op);
    });
    return v === null ? doc[key] == null : doc[key] === v;
  });
}
function collection(name) {
  const docs = rows[name] ?? [];
  return {
    createIndex() {}, createIndexes() {},
    findOne(filter) { return structuredClone(docs.find(d => matches(d, filter)) ?? null); },
    find(filter) { return { sort() { return this; }, toArray: () => structuredClone(docs.filter(d => matches(d, filter))) }; },
    updateOne(filter, update, options) {
      let d = docs.find(row => matches(row, filter));
      if (!d && options?.upsert) { d = { _id: randomUUID(), ...update.$setOnInsert }; docs.push(d); }
      if (!d) return { matchedCount: 0 };
      Object.assign(d, update.$set);
      for (const [key, increment] of Object.entries(update.$inc ?? {})) d[key] = (d[key] ?? 0) + increment;
      return { matchedCount: 1 };
    },
    // The existing drive listing cleans legacy generated jobs. Fixtures contain none.
    deleteMany(filter) { assert.equal(name, 'jobs'); assert.equal(docs.some(d => matches(d, filter)), false); },
    updateMany(filter) { assert.equal(name, 'jobs'); assert.equal(docs.some(d => matches(d, filter)), false); }
  };
}
before(async () => {
  process.env.MONGODB_URI = 'mongodb://unused.invalid:27017';
  process.env.AUTH_SECRET = randomUUID();
  process.env.GOOGLE_CLIENT_ID = 'fixture.invalid';
  mock.method(MongoClient.prototype, 'connect', async function () { return this; });
  mock.method(MongoClient.prototype, 'db', () => ({ collection }));
  hash = await createPasswordHash(password);
  for (const [name,id] of Object.entries(ids)) tokens[name] = await createSession({ id, email: name + '@example.invalid', role: name === 'blank' ? 'STUDENT' : name.toUpperCase() });
  server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(() => {
  rows.users = Object.entries(ids).map(([name,id]) => ({ _id: id, email: name + '@example.invalid', passwordHash: hash,
    ...(name !== 'blank' && { role: name.toUpperCase() }) }));
  rows.student_profiles = [{ _id: 'profile', userId: ids.student, fullName: 'Sample Student', branch, college: 'Example College',
    skills: ['React'], cgpa: 8, backlogs: 0, graduationYear: 2027, projects: [{ title: 'Example project' }],
    resume: { originalName: 'fixture.pdf', fileType: 'pdf', size: 100, resumeText: 'private fixture contents' } }];
  rows.jobs = [{ _id: 'fixture-drive', sourceType: 'ON_CAMPUS', companyName: 'Example Company', role: 'Engineer' }];
  rows.applications = [{ _id: 'fixture-application', userId: ids.student, jobId: 'fixture-drive', hiringType: 'ON_CAMPUS', status: 'Offer' }];
});
after(async () => {
  if (server) { const stopped = once(server, 'close'); server.close(); server.closeAllConnections(); await stopped; }
  mock.restoreAll();
  for (const [key,v] of Object.entries(env)) { if (v == null) delete process.env[key]; else process.env[key] = v; }
});
async function call(path, { actor = 'tpo', body, method = body ? 'PATCH' : 'GET', status = 200, token = tokens[actor] } = {}) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const payload = await res.json();
  assert.equal(res.status, status, JSON.stringify(payload.error));
  return payload.data ?? payload.error;
}
const directory = '/tpo/students', detail = directory + '/' + ids.student;
const change = (status, expectedStatus, extra = {}) => call(detail + '/status', { body: { status, expectedStatus, confirmed: true }, ...extra });

test('TPO directory includes legacy accounts without profiles, supports combined filters, and keeps application counts', async () => {
  assert.equal((await call(directory)).items.length, 2);
  for (const term of ['sample', 'STUDENT@example', 'computer science', 'react']) {
    const { items } = await call(directory + '?branch=' + branch + '&search=' + encodeURIComponent(term));
    assert.deepEqual(items.map(s => [s.studentId, s.applicationCount]), [[ids.student, 1]]);
  }
  assert.deepEqual((await call(directory + '?status=removed')).items, []);
  await call(directory + '?status=unrecognized', { status: 400 });
  assert.equal((await call(directory + '/' + ids.blank)).profileComplete, false);
});
test('TPO profile includes persisted contact, resume metadata, projects and campus application history', async () => {
  const s = await call(detail);
  assert.equal(s.email, 'student@example.invalid');
  assert.equal(s.projects[0].title, 'Example project');
  assert.equal(s.resume.originalName, 'fixture.pdf');
  assert.equal(s.placementStatus, 'Placed');
  assert.equal(s.applications[0].job.companyName, 'Example Company');
  assert.doesNotMatch(JSON.stringify(s), /passwordHash|resumeText|private fixture contents/);
});
test('directory reads retain legacy drive records and application references', async () => {
  delete rows.jobs[0].sourceType;
  delete rows.applications[0].hiringType;
  rows.jobs.push({ _id: 'sample-drive', createdBy: 'system' });
  const before = structuredClone(rows);
  assert.equal((await call(directory)).items.find(s => s.studentId === ids.student).applicationCount, 1);
  assert.equal((await call(detail)).applications[0].job.companyName, 'Example Company');
  assert.deepEqual(rows, before);
});
test('authorized edits use the canonical profile and fill a missing profile without creating a second record', async () => {
  await call(detail, { body: { cgpa: 9, skills: ['Python'], phone: '+1 555 0101234' } });
  assert.equal((await call(detail)).phone, '+15550101234');
  const blank = directory + '/' + ids.blank;
  await call(blank, { actor: 'admin', body: { fullName: 'New learner' } });
  await call(blank, { body: { college: 'Updated college' } });
  assert.equal((await call(blank)).fullName, 'New learner');
  assert.equal(rows.student_profiles.filter(p => p.userId === ids.blank).length, 1);
});
test('rejects invalid values, protected fields and non-student targets before updating', async () => {
  const before = structuredClone(rows);
  for (const body of [{ cgpa: 11 }, { backlogs: 1.5 }, { phone: 'letters' }, { graduationYear: 12 }, { branch: 'unknown' },
    { skills: ['unsupported fixture'] }, { fullName: {} }, { cgpa: false }, { email: 'other@example.invalid' },
    { role: 'ADMIN' }, { password: 'unrelated' }, { sessionVersion: 8 }, { resume: {} }, { studentStatus: 'active' }, {}]) {
    await call(detail, { body, status: 400 });
  }
  for (const [id,status] of [['bad-id',400],[randomUUID(),404],[ids.admin,404]]) {
    await call(directory + '/' + id, { body: { college: 'Other' }, status });
    await call(directory + '/' + id + '/status', { body: { status: 'removed', expectedStatus: 'active', confirmed: true }, status });
  }
  assert.deepEqual(rows, before);
});
test('all management routes enforce authenticated TPO or ADMIN identity', async () => {
  for (const [actor,status] of [['student',403],['anonymous',401]]) {
    await call(directory, { actor, status }); await call(detail, { actor, status });
    await call(detail, { actor, body: { college: 'Updated' }, status });
    await change('inactive', 'active', { actor, status });
  }
  assert.equal((await call(detail, { actor: 'admin' })).studentStatus, 'active');
});
test('deactivation revokes sessions and sign-in; reactivation requires a fresh login', async context => {
  await call('/profile', { actor: 'student' });
  await change('inactive','active');
  assert.equal((await call(detail)).statusChangedBy, ids.tpo);
  assert.ok(Date.parse((await call(detail)).statusChangedAt));
  assert.equal((await call('/profile', { actor: 'student', status: 401 })).code, 'STUDENT_INACTIVE');
  const login = { actor: 'anonymous', method: 'POST', body: { email: 'student@example.invalid', password } };
  await call('/auth/login', { ...login, status: 401 });
  context.mock.method(OAuth2Client.prototype, 'getFederatedSignonCerts', async () => ({ certs: { fixture: true } }));
  context.mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => ({ email: login.body.email, sub: 'fixture-sub', email_verified: true }) }));
  await call('/auth/google', { method: 'POST', body: { credential: 'fixture' }, status: 401 });
  assert.equal(rows.users[0].googleSubject, undefined);
  await change('active','inactive', { actor: 'admin' });
  await call('/profile', { actor: 'student', status: 401 });
  const fresh = await call('/auth/login', login);
  assert.equal((await call('/auth/me', { token: fresh.token })).user.id, ids.student);
});
test('soft removal preserves records, analytics and references and is recoverable through the directory', async () => {
  const profiles = structuredClone(rows.student_profiles), applications = structuredClone(rows.applications), jobs = structuredClone(rows.jobs);
  const dashboard = await call('/tpo/dashboard');
  await change('removed', 'active');
  assert.equal((await call(directory)).items.some(s => s.studentId === ids.student), false);
  assert.equal((await call(directory + '?status=removed')).items[0].studentId, ids.student);
  assert.equal((await call(detail)).applications[0].status, 'Offer');
  assert.deepEqual((await call('/tpo/dashboard')).summary, dashboard.summary);
  await call('/auth/me', { actor: 'student', status: 401 });
  await change('active','removed');
  assert.equal((await call(directory)).items.length, 2);
  assert.deepEqual([rows.student_profiles, rows.applications, rows.jobs], [profiles, applications, jobs]);
});
test('status writes require confirmation, reject stale transitions and replay safely', async () => {
  await call(detail + '/status', { body: { status: 'removed', expectedStatus: 'active' }, status: 400 });
  await change('inactive','active');
  const previous = structuredClone(rows.users[0]);
  await change('inactive','active');
  assert.deepEqual(rows.users[0], previous);
  await change('removed','active', { status: 409 });
  assert.equal(rows.users[0].studentStatus, 'inactive');
});
if (process.env.TPO_STUDENTS_BROWSER === '1') {
  test('Chrome manages students, confirms changes, recovers from failures and restores removed students', async () => {
    const { testStudentDirectoryInChrome } = await import('./tpoStudents.browser.js');
    await testStudentDirectoryInChrome(base, tokens.tpo);
    assert.equal(rows.users[0].studentStatus, 'active');
    assert.equal(rows.users[0].sessionVersion, 4);
    assert.equal(rows.applications.length, 1);
  });
}
