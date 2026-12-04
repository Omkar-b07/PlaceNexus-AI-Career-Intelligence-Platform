import { createHash } from 'node:crypto';
import { requestGeminiJson } from './aiService.js';
import { canonicalSkill, extractSkillName, isCatalogSkill, uniqueSkills, catalogSkills } from './skillNormalization.js';

const technicalFields = ['requiredSkills', 'preferredSkills', 'tools', 'technologies', 'frameworks'];
const textFields = ['responsibilities', 'roleKeywords'];
const stringSchema = { type: 'STRING' };
const stringArraySchema = { type: 'ARRAY', items: stringSchema };
const jdAnalysisResponseSchema = {
  type: 'OBJECT',
  properties: Object.fromEntries([
    ...technicalFields.map((field) => [field, stringArraySchema]),
    ...textFields.map((field) => [field, stringArraySchema])
  ]),
  required: [...technicalFields, ...textFields]
};

function jdError(message, code = 'JD_ANALYSIS_INVALID', statusCode = 422, diagnostic) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  if (diagnostic) error.diagnostic = diagnostic;
  return error;
}

function valueType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function invalidField(path, expected, actual) {
  const diagnostic = {
    stage: 'jd-analysis-validation',
    path,
    expected,
    actual: valueType(actual)
  };
  return jdError(
    `Job-description analysis returned invalid data at ${path} (expected ${expected}; received ${diagnostic.actual}).`,
    'JD_ANALYSIS_INVALID',
    422,
    diagnostic
  );
}

function cleanText(value, maxLength = 240) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength) : '';
}

function cleanTextList(value, label, maxItems = 20, maxLength = 240) {
  if (!Array.isArray(value)) throw invalidField(label, 'array<string>', value);
  const invalidIndex = value.findIndex((item) => typeof item !== 'string');
  if (invalidIndex !== -1) {
    throw invalidField(`${label}[${invalidIndex}]`, 'string', value[invalidIndex]);
  }
  return [...new Set(value.map((item) => cleanText(item, maxLength)).filter(Boolean))].slice(0, maxItems);
}

function cleanTechnicalList(value, label) {
  if (!Array.isArray(value)) {
    throw invalidField(label, 'array<string|skill-object>', value);
  }
  const entities = value.map((item, index) => {
    if (typeof item !== 'string' && (!item || typeof item !== 'object' || Array.isArray(item))) {
      throw invalidField(`${label}[${index}]`, 'string|skill-object', item);
    }
    const name = typeof item === 'string' ? item : extractSkillName(item);
    if (!name && item && typeof item === 'object') {
      throw jdError(
        `Job-description analysis returned invalid data at ${label}[${index}].`,
        'JD_ANALYSIS_INVALID',
        422,
        { stage: 'jd-analysis-validation', path: `${label}[${index}]`, expected: 'skill object with a supported name field', actual: 'object without a skill name' }
      );
    }
    const normalized = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
    if (normalized.length > 120) throw jdError(`Job-description analysis returned an overlong ${label} entry.`);
    return normalized;
  }).filter(Boolean);
  const normalizedSkills = uniqueSkills(entities.map(canonicalSkill)).slice(0, 50);
  const unsupported = normalizedSkills.filter((entity) => !isCatalogSkill(entity));
  if (unsupported.length) {
    throw jdError(
      `Job-description analysis included unsupported ${label}: ${unsupported.slice(0, 5).map((entity) => `"${entity}"`).join(', ')}. Review the extracted skills and try again.`,
      'JD_ANALYSIS_UNSUPPORTED_ENTITY',
      422,
      { stage: 'jd-analysis-validation', path: label, expected: 'skills from the canonical catalog', actual: unsupported.slice(0, 5) }
    );
  }
  return normalizedSkills;
}

function sourceText(jobDescription) {
  const description = cleanText(jobDescription, 12_000);
  if (!description) throw jdError('Enter a job description before analyzing it.', 'JD_DESCRIPTION_REQUIRED', 400);
  if (description.length < 50) throw jdError('Provide a more detailed job description (at least 50 characters) before analyzing it.', 'JD_DESCRIPTION_TOO_SHORT', 400);
  return description;
}

export function jobDescriptionHash(jobDescription) {
  return createHash('sha256').update(sourceText(jobDescription)).digest('hex');
}

function extractionPrompt(jobDescription) {
  return `You extract structured role requirements from one job description. Return JSON only, with exactly this schema and no additional keys:
{"requiredSkills":["skill name"],"preferredSkills":["skill name"],"tools":["skill name"],"technologies":["skill name"],"frameworks":["skill name"],"responsibilities":["short phrase"],"roleKeywords":["short phrase"]}

Rules:
- Extract only information explicitly supported by the job description. Never invent skills, requirements, student suitability, scores, or ranking.
- Put a skill in requiredSkills only when the JD says or clearly indicates required, must have, experience with, proficiency, strong knowledge, or an equivalent mandatory phrase.
- Put a skill in preferredSkills only for preferred, nice-to-have, good-to-have, plus, or similarly optional wording. If wording is ambiguous, prefer preferredSkills.
- Each field must be an array. Every technical-list item must be a string (never an object), and every responsibilities/roleKeywords item must be a string.
- Normalize technical skill names to their standard spelling and capitalization. Technical lists may contain ONLY a matching item from this centralized catalog: ${catalogSkills().join(', ')}.
- Preserve every supported technical requirement from the JD, including API, database, programming language, testing, process, and deployment skills. Do not omit a listed requirement just because it is not a programming language.
- Keep Java and JavaScript distinct. Do not turn Node into Node.js yourself; use a catalog name or recognized alias only when the JD supports it.
- tools, technologies, and frameworks may overlap requiredSkills or preferredSkills, but must also use only catalog skills.
- responsibilities and roleKeywords are short phrases directly supported by the JD.
- Do not add prose, Markdown, or fields outside this JSON object.

JOB DESCRIPTION:
${jobDescription}`;
}

export function normalizeJdAnalysis(rawAnalysis, jobDescription, { requireSourceHash = false } = {}) {
  const description = sourceText(jobDescription);
  if (!rawAnalysis || typeof rawAnalysis !== 'object' || Array.isArray(rawAnalysis)) {
    throw invalidField('$', 'object', rawAnalysis);
  }
  if (requireSourceHash && rawAnalysis.sourceHash !== jobDescriptionHash(description)) {
    throw jdError('The job description changed after analysis. Re-analyze it before saving.', 'JD_ANALYSIS_STALE', 409);
  }

  const normalized = Object.fromEntries(technicalFields.map((field) => [field, cleanTechnicalList(rawAnalysis[field], field)]));
  normalized.preferredSkills = normalized.preferredSkills.filter((skill) => !normalized.requiredSkills.includes(skill));
  for (const field of textFields) normalized[field] = cleanTextList(rawAnalysis[field], field, 20);
  return { ...normalized, sourceHash: jobDescriptionHash(description) };
}

/**
 * Uses Gemini once per JD to extract a reviewable interpretation. Matching is
 * intentionally handled later by jdMatchingService, never by the model.
 */
export async function analyzeJobDescription(jobDescription, generateJson = requestGeminiJson, { requestId } = {}) {
  const description = sourceText(jobDescription);
  let extracted;
  try {
    extracted = await generateJson(extractionPrompt(description), 'Gemini returned no job-description analysis.', {
      responseSchema: jdAnalysisResponseSchema
    });
  } catch (error) {
    if (error?.code?.startsWith('JD_')) throw error;
    if (error?.code === 'GEMINI_INVALID_RESPONSE' || error?.code === 'GEMINI_TRUNCATED_RESPONSE') {
      const diagnostic = error.diagnostic || {
        stage: 'jd-analysis-gemini-parse',
        path: '$',
        expected: 'valid structured JD analysis JSON',
        actual: error.code
      };
      console.warn('[jd-analysis] Gemini response was invalid.', JSON.stringify({ requestId: requestId || null, ...diagnostic }));
      throw jdError(
        'Job-description analysis returned invalid data. Please try again.',
        'JD_ANALYSIS_INVALID',
        502,
        { ...diagnostic, requestId: requestId || null }
      );
    }
    if (error?.code === 'GEMINI_SAFETY_BLOCKED') {
      const diagnostic = error.diagnostic || {
        stage: 'jd-analysis-gemini-response',
        path: '$',
        expected: 'structured JD analysis JSON',
        actual: 'safety-blocked response'
      };
      throw jdError(
        'Gemini could not analyze this job description. Review its contents and try again.',
        'JD_ANALYSIS_BLOCKED',
        422,
        { ...diagnostic, requestId: requestId || null }
      );
    }
    throw jdError('Unable to analyze the job description. Please try again.', 'JD_ANALYSIS_UNAVAILABLE', 503);
  }

  try {
    return { ...normalizeJdAnalysis(extracted, description), analyzedAt: new Date().toISOString() };
  } catch (error) {
    if (error?.diagnostic) {
      console.warn('[jd-analysis] Gemini output failed validation.', JSON.stringify({ requestId: requestId || null, ...error.diagnostic }));
      error.diagnostic = { ...error.diagnostic, requestId: requestId || null };
    }
    throw error;
  }
}
