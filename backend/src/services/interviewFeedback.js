import { requestGeminiJson } from './aiService.js';

const textFields = ['technicalCorrectness', 'completeness', 'clarity', 'relevance', 'communication'];
const listFields = ['strengths', 'weakAreas', 'suggestions'];
const schema = {
  type: 'OBJECT',
  properties: Object.fromEntries([
    ...textFields.map((key) => [key, { type: 'STRING' }]),
    ...listFields.map((key) => [key, { type: 'ARRAY', items: { type: 'STRING' } }])
  ]),
  required: [...textFields, ...listFields]
};

function checkedText(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) throw new Error('Invalid feedback text.');
  return value.trim();
}

function validatedFeedback(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid feedback object.');
  const feedback = {};
  for (const key of textFields) feedback[key] = checkedText(value[key]);
  for (const key of listFields) {
    if (!Array.isArray(value[key]) || value[key].length > 8) throw new Error('Invalid feedback list.');
    feedback[key] = value[key].map(checkedText);
  }
  return feedback;
}

export async function assessInterviewAnswer(question, answer) {
  const reference = { referenceAnswer: question.correctAnswer, explanation: question.explanation || '' };
  if (question.type === 'mcq') {
    const isCorrect = question.correctAnswer === answer;
    return { ...reference, source: 'Reviewed answer key', isCorrect, feedback: {
      suggestions: isCorrect ? [] : ['Compare your selection with the reviewed explanation.']
    } };
  }
  try {
    const response = await requestGeminiJson(
      `Evaluate this practice interview answer using constructive feedback only. Ground each assessment in the supplied answer. Give concise feedback and up to eight items per list.\nQuestion: ${question.question}\nReference approach: ${question.correctAnswer}\nStudent answer: ${answer}`,
      'Gemini returned no feedback.', { responseSchema: schema }
    );
    return { ...reference, isCorrect: null, source: 'Gemini evaluation', feedback: validatedFeedback(response) };
  } catch {
    return { ...reference, isCorrect: null, source: 'Deterministic fallback', feedback: {
      suggestions: ['Compare your answer with the reference approach and identify one point to develop.']
    } };
  }
}
