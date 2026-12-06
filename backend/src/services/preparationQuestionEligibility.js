import { currentBankQuestion } from './preparationQuestionBank.js';

export const difficultyLevels = ['Beginner', 'Intermediate', 'Advanced'];
// Authoring a question must not implicitly authorize a new category/topic pairing.
// Student-facing choices and counts are derived separately from eligible stored questions.
const categoryTopics = {
  aptitude: {
    'Quantitative Aptitude': ['Percentages', 'Profit and Loss', 'Ratio and Proportion', 'Averages', 'Simple Interest', 'Time and Work', 'Time, Speed and Distance'],
    'Logical Reasoning': ['Number and Alphabet Series', 'Coding and Decoding', 'Direction Sense', 'Classification and Odd One Out'],
    'Verbal Ability': ['Synonyms and Antonyms', 'Grammar'],
    'Data Interpretation': ['Tables'],
    'Technical Aptitude': ['SQL and DBMS', 'OOP', 'Computer Networks']
  },
  interview: {
    'Technical Interview': ['JavaScript', 'SQL', 'OOP', 'Data Structures and Algorithms', 'REST APIs', 'DBMS'],
    'HR Interview': ['Tell me about yourself', 'Why should we hire you?', 'Conflict resolution'],
    'Group Discussion': ['AI and Current Technology Trends'],
    'Resume and Project Interview': ['Projects']
  }
};
export const categoriesFor = module => Object.hasOwn(categoryTopics, module) ? Object.keys(categoryTopics[module]) : [];
const text = value => typeof value === 'string' && value.trim() !== '' && value === value.trim();
const normalized = value => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const idOf = q => q._id ?? q.id;

export function supportedFilters(module, category, topic) {
  if (!Object.hasOwn(categoryTopics, module)) return false;
  const topics = categoryTopics[module];
  if (category && !Object.hasOwn(topics, category)) return false;
  if (!topic) return true;
  return category ? topics[category].includes(topic) : Object.values(topics).some(values => values.includes(topic));
}

function validLesson(q) {
  const id = idOf(q);
  if (!text(id) || /[.$\x00]/.test(id) || Object.hasOwn(Object.prototype, id) || (q.id !== undefined && q.id !== id)) return false;
  if (![q.category, q.topic, q.subtopic, q.question, q.source, q.correctAnswer, q.explanation].every(text)) return false;
  if (!supportedFilters(q.module, q.category, q.topic) || !difficultyLevels.includes(q.difficulty)) return false;
  if (q.supportingData != null && (typeof q.supportingData !== 'object' || Array.isArray(q.supportingData)
    || !Object.values(q.supportingData).every(Number.isFinite))) return false;
  if (q.type === 'mcq') {
    if (q.category === 'Group Discussion') return false;
    return Array.isArray(q.options) && q.options.length >= 2 && q.options.every(text)
      && new Set(q.options.map(normalized)).size === q.options.length && q.options.includes(q.correctAnswer);
  }
  return q.module === 'interview' && q.type === (q.category === 'Group Discussion' ? 'discussion' : 'descriptive')
    && (q.options === undefined || (Array.isArray(q.options) && q.options.length === 0));
}

// A duplicate stem with a conflicting key has no safe first-wins interpretation.
function duplicateEntries(rows) {
  const ids = new Set(), stems = new Set(), duplicateIds = new Set(), duplicateStems = new Set();
  for (const q of rows) {
    const id = idOf(q), stem = normalized(q.question);
    if (ids.has(id)) duplicateIds.add(id);
    if (stems.has(stem)) duplicateStems.add(stem);
    ids.add(id);
    stems.add(stem);
  }
  return q => duplicateIds.has(idOf(q)) || duplicateStems.has(normalized(q.question));
}

export function validateSeedBank(rows) {
  for (const q of rows) {
    if (typeof q.active !== 'boolean' || !text(q.verificationStatus) || !validLesson(q)) {
      throw new Error(`Invalid preparation catalog question: ${idOf(q)}`);
    }
  }
  const duplicate = rows.find(duplicateEntries(rows));
  if (duplicate) throw new Error(`Duplicate preparation catalog ID or question: ${idOf(duplicate)}`);
}

export function eligibleBankRows(rows) {
  const valid = rows.filter(q => q.active === true && q.verificationStatus === 'verified')
    .map(currentBankQuestion).filter(validLesson);
  const duplicate = duplicateEntries(valid);
  return valid.filter(q => !duplicate(q));
}

export function bankAvailability(questions) {
  const groups = new Map();
  for (const { category, topic, difficulty } of questions) {
    const key = JSON.stringify([category, topic, difficulty]);
    const group = groups.get(key) ?? { category, topic, difficulty, count: 0 };
    group.count++;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.category.localeCompare(b.category) || a.topic.localeCompare(b.topic)
    || difficultyLevels.indexOf(a.difficulty) - difficultyLevels.indexOf(b.difficulty));
}
