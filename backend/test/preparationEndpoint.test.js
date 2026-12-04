import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import app from '../src/app.js';
import { getPreparationQuestions, PREPARATION_QUESTION_BANK } from '../src/services/preparationQuestionBank.js';

test('mounts aptitude and interview preparation APIs behind authentication', async (context) => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/api/aptitude/dashboard', '/api/interview-prep/dashboard']) {
    const response = await fetch(base + path);
    const payload = await response.json();
    assert.equal(response.status, 401);
    assert.equal(payload.error.code, 'AUTHENTICATION_REQUIRED');
  }
});

test('preparation bank has unique reviewed questions and category filtering', () => {
  const ids = PREPARATION_QUESTION_BANK.map((question) => question.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(PREPARATION_QUESTION_BANK.every((question) => question.correctAnswer && question.explanation));
  assert.ok(getPreparationQuestions({ module:'aptitude' }).length >= 15);
  assert.ok(getPreparationQuestions({ module:'interview', category:'HR Interview' }).some((question) => question.topic === 'Tell me about yourself'));
  assert.ok(getPreparationQuestions({ module:'aptitude', topic:'Percentages' }).every((question) => question.topic === 'Percentages'));
});
