import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeSkill, skillsMatch } from '../src/services/skillNormalization.js';

test('normalizes common technology aliases without conflating unrelated skills', () => {
  const aliases = [
    ['React.js', 'React'],
    ['Node', 'Node.js'],
    ['Express', 'Express.js'],
    ['Mongo', 'MongoDB'],
    ['JS', 'JavaScript'],
    ['HTML5', 'HTML'],
    ['CSS3', 'CSS'],
    ['relational database', 'SQL'],
    ['API test', 'API Testing'],
    ['cloud fundamentals', 'Cloud Computing']
  ];

  for (const [alias, canonical] of aliases) {
    assert.equal(normalizeSkill(alias), normalizeSkill(canonical));
    assert.equal(skillsMatch(alias, canonical), true);
  }

  assert.equal(skillsMatch('Java', 'JavaScript'), false);
  assert.equal(skillsMatch('MongoDB', 'SQL'), false);
  assert.equal(skillsMatch('PostgreSQL', 'SQL'), true);
  assert.equal(skillsMatch('MySQL', 'relational database'), true);
});
