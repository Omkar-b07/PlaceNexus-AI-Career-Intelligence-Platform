import assert from 'node:assert/strict';
import test from 'node:test';
import { PREPARATION_QUESTION_BANK } from '../src/services/preparationQuestionBank.js';
import { bankAvailability, eligibleBankRows, validateSeedBank } from '../src/services/preparationQuestionEligibility.js';
import { configurationOptions, recommendedSelection } from '../../frontend/src/components/preparationConfiguration.ts';

const docs = PREPARATION_QUESTION_BANK.map(({ id, ...fields }) => ({ _id: id, ...fields }));

test('the reviewed catalog has unique stable IDs, valid fields, and 28 eligible module/topic combinations', () => {
  validateSeedBank(PREPARATION_QUESTION_BANK);
  assert.equal(eligibleBankRows(docs).length, 28);
  const categoryCounts = {};
  for (const row of docs) categoryCounts[row.category] = (categoryCounts[row.category] ?? 0) + 1;
  assert.deepEqual(categoryCounts, { 'Quantitative Aptitude': 7, 'Logical Reasoning': 4, 'Verbal Ability': 2,
    'Data Interpretation': 1, 'Technical Aptitude': 3, 'Technical Interview': 6, 'HR Interview': 3,
    'Group Discussion': 1, 'Resume and Project Interview': 1 });
  for (const [module, count, beginner, intermediate] of [['aptitude', 17, 13, 4], ['interview', 11, 4, 7]]) {
    const groups = bankAvailability(eligibleBankRows(docs.filter(q => q.module === module)));
    assert.equal(groups.length, count);
    assert.ok(groups.every(group => group.count === 1));
    assert.equal(groups.filter(group => group.difficulty === 'Beginner').length, beginner);
    assert.equal(groups.filter(group => group.difficulty === 'Intermediate').length, intermediate);
  }
});

test('malformed lessons and unsupported classifications are excluded before counting questions', () => {
  const valid = docs.find(q => q._id === 'int-js-1');
  for (const patch of [{ active: undefined }, { verificationStatus: undefined }, { correctAnswer: 'absent' }, { category: 'HR Interview' }]) {
    assert.throws(() => validateSeedBank([{ ...valid, ...patch }]), /invalid preparation catalog question/i);
  }
  for (const patch of [{ active: false }, { verificationStatus: 'pending' }, { options: ['A', 'a'], correctAnswer: 'A' },
    { options: [null, 'B'] }, { options: ['A'], correctAnswer: 'A' }, { correctAnswer: 'absent' }, { explanation: '' },
    { question: ' ' }, { source: '' }, { subtopic: '' }, { type: 'unknown' }, { difficulty: 'Expert' },
    { category: 'HR Interview' }, { module: 'aptitude' }, { _id: 'invalid.path' }, { id: 'different-id' }]) {
    assert.deepEqual(eligibleBankRows([{ ...valid, ...patch }]), [], JSON.stringify(patch));
  }
});

test('duplicate stable IDs and normalized duplicate prompts cannot be seeded or sampled', () => {
  const base = docs[0];
  for (const other of [{ ...base, question: 'A different question?' },
    { ...base, _id: 'duplicate-stem', question: base.question.replaceAll(' ', '  ').toUpperCase() }]) {
    assert.throws(() => validateSeedBank([base, other]), /duplicate/i);
    assert.deepEqual(eligibleBankRows([base, other]), []);
  }
});

test('the verbal key specifies singular agreement and the JavaScript answer agrees with execution', () => {
  const grammar = docs.find(q => q._id === 'apt-grammar-1');
  assert.match(grammar.question, /singular agreement/);
  assert.match(grammar.explanation, /plural agreement/i);
  assert.equal(grammar.correctAnswer, 'The team is playing well.');
  const js = docs.find(q => q._id === 'int-js-1');
  assert.match(js.question, /\[1, 2\]\.map\(n => n \* 2\)/);
  assert.deepEqual(JSON.parse(js.correctAnswer), [1, 2].map(n => n * 2));
  assert.match(js.explanation, /Array\.prototype\.map/);
});

test('recommendations select a matching category, difficulty and topic and require an explicit smaller size when necessary', () => {
  const groups = bankAvailability(docs.filter(q => q.module === 'interview'));
  const selection = { category: 'Technical Interview', topic: '', difficulty: 'Beginner', size: 3 };
  const next = recommendedSelection(groups, selection, 'Conflict resolution');
  assert.deepEqual(next, { category: 'HR Interview', topic: 'Conflict resolution', difficulty: 'Intermediate', size: 3 });
  const options = configurationOptions(groups, next, 5);
  assert.equal(options.available, 1);
  assert.equal(options.canStart, false);
  assert.deepEqual(options.difficulties, ['Intermediate']);
  assert.ok(!options.topics.includes('JavaScript'));
  assert.equal(configurationOptions(groups, { ...next, size: 1 }, 5).canStart, true);
  assert.equal(configurationOptions([], next, 5).canStart, false);
  assert.deepEqual(recommendedSelection(groups, selection, 'Retired topic'), selection);
});
