import { createHash, randomUUID } from 'node:crypto';
import { analyzeJobDescription, jobDescriptionHash, normalizeJdAnalysis } from './jdAnalysisService.js';
import { matchStudentToJd } from './jdMatchingService.js';
import { findJob } from './jobService.js';
import { requestGeminiJson } from './aiService.js';
import { getCareerRoadmapsCollection, getStudentLearningProgressCollection, getStudentProfilesCollection } from './database.js';
import { getStudentProfile } from './profileService.js';
import { ensureResumeAnalysis, resumeAvailabilityState, resumeEvidenceSkills } from './resumeAnalysisService.js';
import { matchesSkillFilter, normalizeSkill, skillsMatch, uniqueSkills } from './skillNormalization.js';
import { certificationCatalog, courseCatalog } from './careerResourceCatalog.js';

const allowedDurations = new Set([2, 4, 6, 8]);
const skillPriorities = Object.freeze({ High: 0, Medium: 1, Low: 2 });
const courseById = new Map(courseCatalog.map((course) => [course.id, course]));
const certificationById = new Map(certificationCatalog.map((certification) => [certification.id, certification]));
const generationInFlight = new Map();
const stringSchema = { type: 'STRING' };
const stringArraySchema = { type: 'ARRAY', items: stringSchema };
const objectSchema = (properties) => ({
  type: 'OBJECT',
  properties,
  required: Object.keys(properties)
});
const careerRoadmapResponseSchema = objectSchema({
  targetRole: stringSchema,
  jdSummary: stringSchema,
  weeklyPlan: {
    type: 'ARRAY',
    items: objectSchema({
      week: { type: 'INTEGER' },
      objective: stringSchema,
      tasks: {
        type: 'ARRAY',
        items: objectSchema({
          title: stringSchema,
          description: stringSchema,
          skill: stringSchema,
          estimatedHours: { type: 'NUMBER' }
        })
      }
    })
  },
  technicalQuestions: {
    type: 'ARRAY',
    items: objectSchema({
      question: stringSchema,
      answer: stringSchema,
      explanation: stringSchema,
      relatedSkills: stringArraySchema
    })
  },
  hrQuestions: {
    type: 'ARRAY',
    items: objectSchema({ question: stringSchema, answerGuidance: stringSchema })
  },
  dsaTopics: {
    type: 'ARRAY',
    items: objectSchema({
      topic: stringSchema,
      reason: stringSchema,
      practicePrompts: stringArraySchema
    })
  },
  practicalExercises: {
    type: 'ARRAY',
    items: objectSchema({
      title: stringSchema,
      description: stringSchema,
      relatedSkills: stringArraySchema,
      estimatedHours: { type: 'NUMBER' }
    })
  },
  courseAdvice: {
    type: 'ARRAY',
    items: objectSchema({
      catalogId: stringSchema,
      reason: stringSchema,
      relatedSkills: stringArraySchema
    })
  },
  certificationAdvice: {
    type: 'ARRAY',
    items: objectSchema({
      catalogId: stringSchema,
      reason: stringSchema,
      relatedSkills: stringArraySchema
    })
  }
});

export function validateResourceCatalog(catalog) {
  if (!Array.isArray(catalog)) throw roadmapError('The recommendation catalog is unavailable.', 'RESOURCE_CATALOG_INVALID', 500);
  const ids = new Set();
  for (const item of catalog) {
    if (!item || typeof item.id !== 'string' || ids.has(item.id)) {
      throw roadmapError('The recommendation catalog contains an invalid or duplicate ID.', 'RESOURCE_CATALOG_INVALID', 500);
    }
    ids.add(item.id);
    const title = item.title || item.name;
    const provider = item.provider || item.issuer;
    if (typeof title !== 'string' || !title.trim()
      || typeof provider !== 'string' || !provider.trim()
      || !Array.isArray(item.skills) || !item.skills.length
      || item.skills.some((skill) => typeof skill !== 'string' || !skill.trim())) {
      throw roadmapError(`The recommendation catalog has invalid title, provider, or skill metadata for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
    if ((item.difficulty !== undefined && item.difficulty !== null && typeof item.difficulty !== 'string')
      || (item.estimatedHours !== undefined && item.estimatedHours !== null
        && (!Number.isFinite(item.estimatedHours) || item.estimatedHours <= 0))
      || (item.instructor !== undefined && (typeof item.instructor !== 'string' || item.instructor.length > 240))
      || (item.thumbnailUrl !== undefined && typeof item.thumbnailUrl !== 'string')
      || (item.roleKeywords !== undefined && (!Array.isArray(item.roleKeywords)
        || item.roleKeywords.some((keyword) => typeof keyword !== 'string')))
      || (item.prerequisites !== undefined && (!Array.isArray(item.prerequisites)
        || item.prerequisites.some((prerequisite) => typeof prerequisite !== 'string')))) {
      throw roadmapError(`The recommendation catalog has invalid optional metadata for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
    let url;
    let sourceUrl;
    try {
      url = new URL(item.url);
      sourceUrl = new URL(item.sourceUrl);
    } catch {
      throw roadmapError(`The recommendation catalog contains an invalid link for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
    if (url.protocol !== 'https:' || sourceUrl.protocol !== 'https:' || url.hostname !== sourceUrl.hostname) {
      throw roadmapError(`The recommendation catalog contains an unsafe or mismatched link for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
    if (item.thumbnailUrl !== undefined) {
      let thumbnailUrl;
      try { thumbnailUrl = new URL(item.thumbnailUrl); } catch {
        throw roadmapError(`The recommendation catalog contains an invalid thumbnail for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
      }
      if (thumbnailUrl.protocol !== 'https:' || thumbnailUrl.hostname !== 'img-c.udemycdn.com') {
        throw roadmapError(`The recommendation catalog contains an unsafe thumbnail for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
      }
    }
    const priceStatus = item.priceStatus || item.costStatus || 'UNVERIFIED';
    if (!['FREE', 'PAID', 'UNVERIFIED'].includes(priceStatus)) {
      throw roadmapError(`The recommendation catalog has an invalid price state for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
    const price = item.price ?? item.examCost;
    const currency = item.currency;
    if ((priceStatus === 'PAID' && (!Number.isFinite(price) || price <= 0 || typeof currency !== 'string' || !currency.trim()))
      || (priceStatus !== 'PAID' && price !== null && price !== undefined)) {
      throw roadmapError(`The recommendation catalog has inconsistent price metadata for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
    const verificationStatus = item.sourceVerificationStatus || 'VERIFIED_PAGE';
    if (!['VERIFIED_PAGE', 'VERIFIED_LISTING_URL', 'UNVERIFIED_CANDIDATE'].includes(verificationStatus)) {
      throw roadmapError(`The recommendation catalog has an invalid verification state for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
    const hasVerificationTimestamp = Number.isFinite(Date.parse(item.sourceVerifiedAt));
    if ((verificationStatus === 'UNVERIFIED_CANDIDATE' && (item.sourceVerifiedAt !== null || hasVerificationTimestamp))
      || (verificationStatus !== 'UNVERIFIED_CANDIDATE' && !hasVerificationTimestamp)) {
      throw roadmapError(`The recommendation catalog has no valid verification timestamp for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
    if (item.certificateStatus !== undefined
      && !['AVAILABLE', 'UNAVAILABLE', 'UNVERIFIED'].includes(item.certificateStatus)) {
      throw roadmapError(`The recommendation catalog has an invalid certificate state for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
    if (item.prerequisiteStatus !== undefined
      && !['VERIFIED', 'UNVERIFIED'].includes(item.prerequisiteStatus)) {
      throw roadmapError(`The recommendation catalog has an invalid prerequisite state for ${item.id}.`, 'RESOURCE_CATALOG_INVALID', 500);
    }
  }
  return true;
}

function roadmapError(message, code = 'ROADMAP_INVALID', statusCode = 400, diagnostic) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  if (diagnostic) error.diagnostic = diagnostic;
  return error;
}

function invalidRoadmapOutput(path, reason, actual = reason) {
  const diagnostic = {
    stage: 'roadmap-output-validation',
    path,
    expected: 'canonical roadmap response schema and business constraints',
    actual
  };
  return roadmapError(`Roadmap generation returned invalid data at ${path}.`, 'ROADMAP_AI_INVALID', 502, diagnostic);
}

function cleanText(value, maxLength = 500) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength) : '';
}

function list(value, label, maxItems = 20, maxLength = 300) {
  if (!Array.isArray(value)) {
    throw invalidRoadmapOutput(label, 'expected an array');
  }
  if (value.length > maxItems) {
    throw invalidRoadmapOutput(label, `expected no more than ${maxItems} entries`);
  }
  if (value.some((item) => typeof item !== 'string')) {
    throw invalidRoadmapOutput(label, 'expected string entries');
  }
  if (value.some((item) => item.length > maxLength)) {
    throw invalidRoadmapOutput(label, `entries must not exceed ${maxLength} characters`);
  }
  return [...new Set(value.map((item) => cleanText(item, maxLength)).filter(Boolean))];
}

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidRoadmapOutput(label, 'expected an object');
  }
  return value;
}

function exactKeys(value, keys, label) {
  const item = object(value, label);
  if (Object.keys(item).length !== keys.length || keys.some((key) => !Object.hasOwn(item, key))) {
    const missing = keys.filter((key) => !Object.hasOwn(item, key));
    const extra = Object.keys(item).filter((key) => !keys.includes(key));
    const reason = missing.length ? `missing required field ${missing[0]}` : `unexpected field ${extra[0]}`;
    throw invalidRoadmapOutput(label, reason);
  }
  return item;
}

function boundedNumber(value, label, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw invalidRoadmapOutput(label, `expected a number from ${min} through ${max}`);
  }
  return Math.round(value * 10) / 10;
}

function validatedText(value, path, maxLength, { allowEmpty = false } = {}) {
  if (typeof value !== 'string') throw invalidRoadmapOutput(path, 'expected a string');
  if (value.length > maxLength) throw invalidRoadmapOutput(path, `must not exceed ${maxLength} characters`);
  const normalized = cleanText(value, maxLength);
  if (!allowEmpty && !normalized) throw invalidRoadmapOutput(path, 'must not be empty');
  return normalized;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function profileSkillsVersion(skills) {
  return sha256(JSON.stringify(uniqueSkills(skills).map(normalizeSkill).sort()));
}

function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw roadmapError('Roadmap input must be an object.');
  }
  const weeks = Number(input.weeks);
  if (!allowedDurations.has(weeks)) throw roadmapError('Choose a 2, 4, 6, or 8 week roadmap.');
  if (!['profile', 'resume'].includes(input.evidenceMode)) {
    throw roadmapError('Choose Profile Skills or Resume Analysis evidence.');
  }
  if (input.jobId !== undefined && (typeof input.jobId !== 'string' || !input.jobId.trim() || input.jobId.length > 80)) {
    throw roadmapError('The selected job ID is invalid.');
  }
  if (input.jobDescription !== undefined && (typeof input.jobDescription !== 'string' || input.jobDescription.length > 12_000)) {
    throw roadmapError('Job descriptions must be text no longer than 12,000 characters.');
  }
  if (input.targetRole !== undefined && typeof input.targetRole !== 'string') throw roadmapError('Target role must be text.');
  if (input.preferences !== undefined && (!input.preferences || typeof input.preferences !== 'object' || Array.isArray(input.preferences))) {
    throw roadmapError('Study preferences must be an object.');
  }
  const hasJobId = Boolean(input.jobId?.trim());
  const description = cleanText(input.jobDescription || '', 12_000);
  if (hasJobId && description) throw roadmapError('Select a saved job or enter a job description, not both.');
  if (!hasJobId && !description) throw roadmapError('Select a job description or enter one before generating a roadmap.');
  if (!hasJobId && description.length < 50) {
    throw roadmapError('Enter a job description with at least 50 characters.', 'JD_DESCRIPTION_TOO_SHORT');
  }

  const budget = input.preferences?.budget || 'ANY';
  if (!['ANY', 'FREE', 'PAID'].includes(budget)) throw roadmapError('Choose a valid course budget preference.');
  const difficulty = input.preferences?.difficulty || 'ANY';
  if (!['ANY', 'Beginner', 'Intermediate', 'Advanced'].includes(difficulty)) {
    throw roadmapError('Choose a valid learning difficulty.');
  }
  const hoursPerWeek = input.preferences?.hoursPerWeek === undefined ? 6 : Number(input.preferences.hoursPerWeek);
  if (!Number.isFinite(hoursPerWeek) || hoursPerWeek < 1 || hoursPerWeek > 60) {
    throw roadmapError('Available study time must be between 1 and 60 hours per week.');
  }

  return {
    weeks,
    evidenceMode: input.evidenceMode,
    jobId: hasJobId ? input.jobId.trim().slice(0, 80) : null,
    jobDescription: hasJobId ? '' : description,
    targetRole: cleanText(input.targetRole, 120),
    preferences: { budget, difficulty, hoursPerWeek }
  };
}

async function resolveTarget(input, dependencies) {
  if (input.jobId) {
    const job = await dependencies.findJob(input.jobId);
    if (!job || job.sourceType !== 'ON_CAMPUS' || job.jobStatus !== 'PUBLISHED' || job.status !== 'active') {
      throw roadmapError('That saved job is no longer available. Choose another job or paste its description.', 'ROADMAP_JOB_UNAVAILABLE', 404);
    }
    const description = cleanText(job.jobDescription, 12_000);
    if (description.length < 50) throw roadmapError('The selected job description is too short for a roadmap.', 'JD_DESCRIPTION_TOO_SHORT');
    let jdAnalysis;
    try {
      jdAnalysis = normalizeJdAnalysis(job.jdAnalysis, description, { requireSourceHash: true });
    } catch (error) {
      if (error?.code !== 'JD_ANALYSIS_STALE' && error?.code !== 'JD_ANALYSIS_INVALID') throw error;
      jdAnalysis = await dependencies.analyzeJobDescription(description);
    }
    return {
      target: { jobId: job.id, companyName: job.companyName || '', role: job.role || '', jobDescription: description, updatedAt: job.updatedAt || null },
      jdAnalysis
    };
  }

  const description = cleanText(input.jobDescription, 12_000);
  const jdAnalysis = await dependencies.analyzeJobDescription(description);
  const role = input.targetRole || jdAnalysis.roleKeywords[0] || 'Target role';
  return { target: { jobId: null, companyName: '', role, jobDescription: description, updatedAt: null }, jdAnalysis };
}

async function resolveEvidence(user, mode, dependencies) {
  if (mode === 'profile') {
    const profile = await dependencies.getStudentProfile(user);
    const skills = uniqueSkills(profile.skills);
    return { skills, sourceVersion: profileSkillsVersion(skills), availability: 'READY' };
  }

  const profile = await dependencies.getStoredProfile(user.id);
  if (!profile) throw roadmapError('Resume Analysis is unavailable because no parsed resume is available.', 'RESUME_UNAVAILABLE', 409);
  const availability = resumeAvailabilityState(profile);
  if (!['PARSED', 'PARSING_PENDING'].includes(availability)) {
    throw roadmapError('Resume Analysis is unavailable because the canonical resume is missing or has not been successfully parsed.', 'RESUME_UNAVAILABLE', 409);
  }
  const analyzed = await dependencies.ensureResumeAnalysis(profile);
  if (analyzed.resumeAnalysis?.status !== 'READY') {
    throw roadmapError('Resume Analysis could not read the parsed resume right now. Retry after checking the resume.', 'RESUME_ANALYSIS_UNAVAILABLE', 503);
  }
  return {
    skills: resumeEvidenceSkills(analyzed.resumeAnalysis),
    sourceVersion: analyzed.resumeAnalysis.resumeHash,
    availability: 'READY'
  };
}

function recommendationResult(catalog, gaps, target, preferences, kind) {
  const gapItems = uniqueSkills(gaps.map((gap) => typeof gap === 'string' ? gap : gap?.skill))
    .map((skill) => ({
      skill,
      priority: gaps.find((gap) => typeof gap !== 'string' && normalizeSkill(gap?.skill) === normalizeSkill(skill))?.priority === 'High'
        ? 'High'
        : 'Medium'
    }));
  const role = `${target.role} ${target.jobDescription}`.toLowerCase();
  const entries = Array.isArray(catalog) ? catalog : [];
  const candidates = entries.map((item) => {
      const catalogSkills = Array.isArray(item.skills) ? item.skills : [];
      const matchedSkills = gapItems
        .filter((gap) => catalogSkills.some((skill) => skillsMatch(skill, gap.skill)))
        .map((gap) => gap.skill);
      const highPriorityCoverage = gapItems
        .filter((gap) => gap.priority === 'High' && matchedSkills.some((skill) => normalizeSkill(skill) === normalizeSkill(gap.skill)))
        .length;
      const roleMatch = (Array.isArray(item.roleKeywords) ? item.roleKeywords : [])
        .some((keyword) => role.includes(keyword.toLowerCase()));
      const relevant = gapItems.length ? matchedSkills.length > 0 : roleMatch;
      const priceStatus = item.priceStatus || item.costStatus || 'UNVERIFIED';
      const difficulty = typeof item.difficulty === 'string' && item.difficulty.trim() ? item.difficulty : 'Unverified';
      const knownDifficulty = difficulty.toLowerCase() !== 'unverified';
      const difficultyFit = preferences.difficulty === 'ANY' ? 0
        : difficulty === preferences.difficulty ? 2
          : difficulty === 'All Levels' ? 1
            : knownDifficulty ? -1 : 0;
      const budgetFit = preferences.budget === 'ANY' ? 0
        : priceStatus === preferences.budget ? 2
          : priceStatus === 'UNVERIFIED' ? 1 : 0;
      const verificationStatus = item.sourceVerificationStatus || 'VERIFIED_PAGE';
      const metadataScore = Number(verificationStatus === 'VERIFIED_PAGE')
        + Number(verificationStatus === 'VERIFIED_LISTING_URL')
        + Number(Number.isFinite(item.estimatedHours))
        + Number(knownDifficulty)
        + Number(priceStatus !== 'UNVERIFIED');
      const exclusionReasons = [];
      if (!relevant) exclusionReasons.push(gapItems.length ? 'no-relevant-skill-gap-match' : 'no-target-role-keyword-match');
      return {
        item,
        matchedSkills: uniqueSkills(matchedSkills),
        highPriorityCoverage,
        roleMatch,
        relevant,
        difficultyFit,
        budgetFit,
        metadataScore,
        exclusionReasons
      };
    });
  const relevant = candidates.filter((candidate) => candidate.relevant);
  const ranked = [...relevant]
    .sort((left, right) => right.highPriorityCoverage - left.highPriorityCoverage
      || right.matchedSkills.length - left.matchedSkills.length
      || right.difficultyFit - left.difficultyFit
      || right.budgetFit - left.budgetFit
      || right.metadataScore - left.metadataScore
      || Number(right.roleMatch) - Number(left.roleMatch)
      || left.item.title.localeCompare(right.item.title))
    .slice(0, kind === 'course' ? 12 : 3);
  const selected = new Set(ranked.map((candidate) => candidate.item.id));
  const exclusions = candidates.flatMap((candidate) => {
    const reasons = [...candidate.exclusionReasons];
    if (!reasons.length && !selected.has(candidate.item.id)) reasons.push('recommendation-limit');
    return reasons.length ? [{ id: candidate.item.id, reasons }] : [];
  });
  const normalizedCatalogSkillTags = uniqueSkills(candidates.flatMap(({ item }) => item.skills || []))
    .map(normalizeSkill);
  return {
    recommendations: ranked.map(({ item, matchedSkills }) => ({ ...item, matchedSkills })),
    diagnostics: {
      totalCatalogEntries: entries.length,
      activeCatalogEntries: entries.filter((item) => item?.active !== false && item?.status !== 'inactive').length,
      validCatalogEntries: entries.filter((item) => item && typeof item.id === 'string' && Array.isArray(item.skills)).length,
      extractedSkillGaps: gapItems.map((gap) => gap.skill),
      normalizedCatalogSkillTags,
      counts: {
        afterRelevance: relevant.length,
        afterBudgetPreference: relevant.length,
        afterDifficultyPreference: relevant.length,
        returned: ranked.length
      },
      exclusions
    }
  };
}

function recommendedResources(catalog, gaps, target, preferences, kind, _weeks = 4, { logDiagnostics = false } = {}) {
  const result = recommendationResult(catalog, gaps, target, preferences, kind);
  if (logDiagnostics && process.env.NODE_ENV === 'development') {
    console.info(`[career-roadmap] ${kind} recommendation diagnostics`, JSON.stringify(result.diagnostics));
  }
  return result.recommendations;
}

function roleSkillVariants(roles, field) {
  return uniqueSkills(roles.flatMap((role) => Array.isArray(role[field]) ? role[field] : [])
    // A slash separates alternatives unless it belongs to the skill CI/CD.
    .flatMap((skill) => String(skill).replace(/\s*\/\s*/g, '/')
      .split(/\s+or\s+|(?<!\bCI)\/|\/(?!CD\b)/i)));
}

function courseSkillMatches(course, skills) {
  return skills.filter((skill) => (course.skills || []).some((courseSkill) => skillsMatch(courseSkill, skill)));
}

function roleMatchedSkills(course, role) {
  return courseSkillMatches(course, [
    ...roleSkillVariants([role], 'requiredSkills'),
    ...roleSkillVariants([role], 'recommendedTopics')
  ]);
}

export function recommendIndustryCourses(courses, roles, selectedRole = null, branchLabel = '') {
  const relevantRoles = selectedRole ? [selectedRole] : roles;
  if (!relevantRoles.length) return [];

  const requiredSkills = roleSkillVariants(relevantRoles, 'requiredSkills');
  const topicSkills = roleSkillVariants(relevantRoles, 'recommendedTopics')
    .filter((skill) => !requiredSkills.some((required) => skillsMatch(required, skill)));
  const targetRole = relevantRoles.map((role) => role.title).join(' ');
  const target = {
    role: targetRole,
    jobDescription: relevantRoles.map((role) => [
      role.title,
      ...(role.requiredSkills || []),
      ...(role.recommendedTopics || [])
    ].join(' ')).join(' ')
  };
  const verifiedUdemyCourses = (Array.isArray(courses) ? courses : []).filter((course) =>
    course.provider === 'Udemy'
      && ['VERIFIED_PAGE', 'VERIFIED_LISTING_URL'].includes(course.sourceVerificationStatus)
  );
  const gaps = [
    ...requiredSkills.map((skill) => ({ skill, priority: 'High' })),
    ...topicSkills.map((skill) => ({ skill, priority: 'Medium' }))
  ];
  const preferences = { budget: 'ANY', difficulty: 'ANY' };
  const rankedBySkills = recommendedResources(verifiedUdemyCourses, gaps, target, preferences, 'course');
  const rankedByRole = recommendedResources(verifiedUdemyCourses, [], target, preferences, 'course');
  const candidates = [...new Map([...rankedBySkills, ...rankedByRole].map((course) => [course.id, course])).values()]
    .slice(0, 12);

  return candidates.map((course) => {
    const matchedRequiredSkills = courseSkillMatches(course, requiredSkills);
    const matchedTopicSkills = courseSkillMatches(course, topicSkills);
    const matchedSkills = uniqueSkills([...matchedRequiredSkills, ...matchedTopicSkills]);
    const matchedRoles = relevantRoles.map((role) => ({ role, skills: roleMatchedSkills(course, role) }))
      .filter((match) => match.skills.length > 0)
      .sort((left, right) => right.skills.length - left.skills.length);
    const roleKeywordMatches = (course.roleKeywords || []).filter((keyword) =>
      targetRole.toLocaleLowerCase().includes(keyword.toLocaleLowerCase())
    );
    const relatedRoleMatch = matchedRoles[0];
    const relatedRole = relatedRoleMatch?.role || relevantRoles.find((role) =>
      roleKeywordMatches.some((keyword) => role.title.toLocaleLowerCase().includes(keyword.toLocaleLowerCase()))
    ) || relevantRoles[0];
    const roleDomain = relatedRole.domain?.label || relatedRole.domainId || 'your permitted industry';
    const relevance = selectedRole
      ? 'JOB_ROLE_RECOMMENDED'
      : matchedRequiredSkills.length ? 'HIGHLY_RELEVANT' : 'RELATED_DOMAIN';
    const reasonSkills = relatedRoleMatch?.skills || matchedSkills;
    const reason = reasonSkills.length
      ? `${course.title} covers ${reasonSkills.join(', ')}, which ${selectedRole ? `match skills for ${relatedRole.title}` : `are listed for ${relatedRole.title}`} in the ${roleDomain} domain${branchLabel ? ` available to your ${branchLabel} branch` : ''}.`
      : `${course.title} is listed for ${roleKeywordMatches.join(', ')}, matching ${relatedRole.title} in the ${roleDomain} domain${branchLabel ? ` available to your ${branchLabel} branch` : ''}.`;

    return { ...course, matchedSkills, relevance, reason };
  });
}

function promptFor({ target, jdAnalysis, match, evidenceMode, weeks, preferences, courses, certifications }, repairInstruction = '') {
  const questions = 'Return one JSON object matching the supplied structured response schema exactly. Do not use Markdown fences or add any fields.';
  return `Create a personalized ${weeks}-week job-preparation roadmap.

${questions}

Rules:
- Use only the supplied JD requirements and permitted evidence summary. Do not invent student skills, scores, experience, eligibility, credentials, resources, catalog IDs, prices, URLs, ratings, or certification policies.
- Deterministic matching is authoritative. Matched skills: ${JSON.stringify(match.requiredMatched.concat(match.preferredMatched))}. Missing skills: ${JSON.stringify(match.requiredMissing.concat(match.preferredMissing))}. Select task skill values only from ${JSON.stringify(uniqueSkills([...jdAnalysis.requiredSkills, ...jdAnalysis.preferredSkills]))}.
- Use exactly ${weeks} weeklyPlan entries numbered 1 through ${weeks}. Provide 2-5 actionable tasks each week. Weekly task estimates together should be plausible for about ${preferences.hoursPerWeek} hours of study.
- Interview answers are study guidance, not claims about the student's experience. Include exactly 3 technical questions, 0-5 relevant HR questions, and 0-6 DSA topics only if the target role is technical. Do not return a one-item placeholder array for technicalQuestions.
- Include 1-4 practical exercises grounded in the requirements.
- Include exactly one courseAdvice entry for every listed course and no other IDs: ${JSON.stringify(courses.map(({ id, title, skills }) => ({ id, title, skills })))}. Include exactly one certificationAdvice entry for every listed certification and no other IDs: ${JSON.stringify(certifications.map(({ id, name, skills }) => ({ id, name, skills })))}.
- For courseAdvice and certificationAdvice, relatedSkills must contain only skill names present in JD analysis requirements; use [] when no listed resource skill matches.
- Do not include course/certification URLs or pricing.
- evidenceMode is ${evidenceMode}. Do not refer to the other evidence source.
- JD analysis: ${JSON.stringify({ role: target.role, requiredSkills: jdAnalysis.requiredSkills, preferredSkills: jdAnalysis.preferredSkills, responsibilities: jdAnalysis.responsibilities, roleKeywords: jdAnalysis.roleKeywords })}
- JD summary source text: ${target.jobDescription.slice(0, 3_000)}
- Student evidence skills from ${evidenceMode}: ${JSON.stringify(uniqueSkills(match._evidenceSkills || []))}
- Time and budget preferences: ${JSON.stringify(preferences)}
- Match summary: ${JSON.stringify({ requiredMatched: match.requiredMatched, requiredMissing: match.requiredMissing, preferredMatched: match.preferredMatched, preferredMissing: match.preferredMissing })}
${repairInstruction ? `\nYour previous response did not pass validation: ${repairInstruction}\nReturn a complete corrected object matching the response schema. Do not explain the correction.` : ''}
`;
}

function normalizeAdvice(items, catalog, label, selectedSkills, weeklyPlan) {
  if (!Array.isArray(items) || items.length !== catalog.length) {
    throw invalidRoadmapOutput(label, `expected exactly ${catalog.length} recommendations`);
  }
  const known = new Map(catalog.map((item) => [item.id, item]));
  const catalogOrder = new Map(catalog.map((item, index) => [item.id, index]));
  const seen = new Set();
  return items.map((value) => {
    const itemPath = `${label}[${seen.size}]`;
    const item = exactKeys(value, ['catalogId', 'reason', 'relatedSkills'], itemPath);
    if (typeof item.catalogId !== 'string' || !known.has(item.catalogId) || seen.has(item.catalogId)) {
      throw invalidRoadmapOutput(`${itemPath}.catalogId`, 'unknown or duplicate catalog ID');
    }
    seen.add(item.catalogId);
    const modelSkills = list(item.relatedSkills, `${itemPath}.relatedSkills`, 10, 120);
    if (modelSkills.some((skill) => !selectedSkills.has(normalizeSkill(skill)))) {
      throw invalidRoadmapOutput(`${itemPath}.relatedSkills`, 'contains a skill outside the JD requirements');
    }
    const knownResource = known.get(item.catalogId);
    const relatedSkills = uniqueSkills([...knownResource.matchedSkills, ...modelSkills]);
    const reason = validatedText(item.reason, `${itemPath}.reason`, 600);
    const relatedTasks = weeklyPlan.flatMap((week) => week.tasks
      .filter((task) => task.skill && relatedSkills.some((skill) => normalizeSkill(skill) === normalizeSkill(task.skill)))
      .map((task) => ({ week: week.week, taskId: task.id, title: task.title })));
    return { ...knownResource, reason, relatedSkills, relatedTasks };
  }).sort((left, right) => catalogOrder.get(left.id) - catalogOrder.get(right.id));
}

function normalizeGenerated(raw, context) {
  exactKeys(raw, ['targetRole', 'jdSummary', 'weeklyPlan', 'technicalQuestions', 'hrQuestions', 'dsaTopics', 'practicalExercises', 'courseAdvice', 'certificationAdvice'], 'roadmap');
  validatedText(raw.targetRole, 'targetRole', 120);
  const allowedSkills = new Set(uniqueSkills([...context.jdAnalysis.requiredSkills, ...context.jdAnalysis.preferredSkills]).map(normalizeSkill));
  if (!Array.isArray(raw.weeklyPlan) || raw.weeklyPlan.length !== context.weeks) {
    throw invalidRoadmapOutput('weeklyPlan', `expected exactly ${context.weeks} weeks`);
  }
  const weeklyPlan = raw.weeklyPlan.map((value, index) => {
    const week = exactKeys(value, ['week', 'objective', 'tasks'], `week ${index + 1}`);
    if (typeof week.week !== 'number' || week.week !== index + 1 || !Array.isArray(week.tasks) || week.tasks.length < 2 || week.tasks.length > 5) {
      throw invalidRoadmapOutput(`weeklyPlan[${index}]`, 'week number must match its position and contain 2-5 tasks');
    }
    return {
      week: index + 1,
      objective: validatedText(week.objective, `weeklyPlan[${index}].objective`, 500),
      tasks: week.tasks.map((taskValue, taskIndex) => {
        const taskPath = `weeklyPlan[${index}].tasks[${taskIndex}]`;
        const task = exactKeys(taskValue, ['title', 'description', 'skill', 'estimatedHours'], taskPath);
        const title = validatedText(task.title, `${taskPath}.title`, 160);
        const taskDescription = validatedText(task.description, `${taskPath}.description`, 600);
        const skill = validatedText(task.skill, `${taskPath}.skill`, 120, { allowEmpty: true });
        if (skill && !allowedSkills.has(normalizeSkill(skill))) {
          throw invalidRoadmapOutput(`${taskPath}.skill`, 'contains a skill outside the JD requirements');
        }
        return {
          id: randomUUID(),
          title,
          description: taskDescription,
          skill,
          estimatedHours: boundedNumber(task.estimatedHours, `${taskPath}.estimatedHours`, 0.1, 30),
          completed: false
        };
      })
    };
  });

  const tech = raw.technicalQuestions;
  if (!Array.isArray(tech) || tech.length < 3 || tech.length > 8) {
    throw invalidRoadmapOutput(
      'technicalQuestions',
      'array containing 3-8 interview question objects',
      Array.isArray(tech) ? `array containing ${tech.length} items` : `${typeof tech}${tech === null ? ' (null)' : ''}`
    );
  }
  const technicalQuestions = tech.map((value, index) => {
    const itemPath = `technicalQuestions[${index}]`;
    const item = exactKeys(value, ['question', 'answer', 'explanation', 'relatedSkills'], itemPath);
    const relatedSkills = list(item.relatedSkills, `${itemPath}.relatedSkills`, 8, 120);
    if (relatedSkills.some((skill) => !allowedSkills.has(normalizeSkill(skill)))) {
      throw invalidRoadmapOutput(`${itemPath}.relatedSkills`, 'contains a skill outside the JD requirements');
    }
    return {
      question: validatedText(item.question, `${itemPath}.question`, 500),
      answer: validatedText(item.answer, `${itemPath}.answer`, 1_500),
      explanation: validatedText(item.explanation, `${itemPath}.explanation`, 800),
      relatedSkills
    };
  });

  const hrRaw = raw.hrQuestions;
  if (!Array.isArray(hrRaw) || hrRaw.length > 5) throw invalidRoadmapOutput('hrQuestions', 'expected an array with at most 5 items');
  const hrQuestions = hrRaw.map((value, index) => {
    const itemPath = `hrQuestions[${index}]`;
    const item = exactKeys(value, ['question', 'answerGuidance'], itemPath);
    return {
      question: validatedText(item.question, `${itemPath}.question`, 500),
      answerGuidance: validatedText(item.answerGuidance, `${itemPath}.answerGuidance`, 1_000)
    };
  });

  const dsaRaw = raw.dsaTopics;
  if (!Array.isArray(dsaRaw) || dsaRaw.length > 6) throw invalidRoadmapOutput('dsaTopics', 'expected an array with at most 6 items');
  const dsaTopics = dsaRaw.map((value, index) => {
    const itemPath = `dsaTopics[${index}]`;
    const item = exactKeys(value, ['topic', 'reason', 'practicePrompts'], itemPath);
    return {
      topic: validatedText(item.topic, `${itemPath}.topic`, 120),
      reason: validatedText(item.reason, `${itemPath}.reason`, 400),
      practicePrompts: list(item.practicePrompts, `${itemPath}.practicePrompts`, 8, 300)
    };
  });

  const exercisesRaw = raw.practicalExercises;
  if (!Array.isArray(exercisesRaw) || exercisesRaw.length < 1 || exercisesRaw.length > 4) {
    throw invalidRoadmapOutput('practicalExercises', 'expected 1-4 exercises');
  }
  const practicalExercises = exercisesRaw.map((value, index) => {
    const itemPath = `practicalExercises[${index}]`;
    const item = exactKeys(value, ['title', 'description', 'relatedSkills', 'estimatedHours'], itemPath);
    const relatedSkills = list(item.relatedSkills, `${itemPath}.relatedSkills`, 8, 120);
    if (relatedSkills.some((skill) => !allowedSkills.has(normalizeSkill(skill)))) {
      throw invalidRoadmapOutput(`${itemPath}.relatedSkills`, 'contains a skill outside the JD requirements');
    }
    return {
      title: validatedText(item.title, `${itemPath}.title`, 160),
      description: validatedText(item.description, `${itemPath}.description`, 800),
      relatedSkills,
      estimatedHours: boundedNumber(item.estimatedHours, `${itemPath}.estimatedHours`, 0.1, 100)
    };
  });

  const jdSummary = validatedText(raw.jdSummary, 'jdSummary', 1_000);
  return {
    targetRole: context.target.role,
    jdSummary,
    weeklyPlan,
    technicalQuestions,
    hrQuestions,
    dsaTopics,
    practicalExercises,
    courseRecommendations: normalizeAdvice(raw.courseAdvice, context.courses, 'course', allowedSkills, weeklyPlan),
    certificationRecommendations: normalizeAdvice(raw.certificationAdvice, context.certifications, 'certification', allowedSkills, weeklyPlan)
  };
}

function inputKey(context) {
  return sha256(JSON.stringify({
    userId: context.userId,
    jobId: context.target.jobId,
    companyName: context.target.companyName,
    targetRole: context.target.role,
    jdHash: context.jdHash,
    evidenceMode: context.evidenceMode,
    sourceVersion: context.sourceVersion,
    weeks: context.weeks,
    preferences: context.preferences
  }));
}

async function createRoadmapDocument(context, generated) {
  const collection = await context.getRoadmaps();
  const requestHash = context.requestHash || inputKey(context);
  if (!context.force) {
    const cached = await collection.findOne({ userId: context.userId, requestHash });
    if (cached) return publicRoadmap({ ...cached, stale: await context.isStale(cached) });
  }
  const now = new Date().toISOString();
  const [matchingRequest, requestedRoadmap] = await Promise.all([
    collection.findOne({ userId: context.userId, requestHash }),
    context.roadmapId ? collection.findOne({ _id: context.roadmapId, userId: context.userId }) : null
  ]);
  const existing = matchingRequest || requestedRoadmap;
  const document = {
    _id: existing?._id || randomUUID(),
    userId: context.userId,
    requestHash,
    target: context.target,
    jdAnalysis: context.jdAnalysis,
    jdHash: context.jdHash,
    evidenceMode: context.evidenceMode,
    sourceVersion: context.sourceVersion,
    skillMatch: context.skillMatch,
    prioritizedGaps: context.prioritizedGaps,
    weeks: context.weeks,
    preferences: context.preferences,
    ...generated,
    generationSource: 'gemini',
    roadmapVersion: (existing?.roadmapVersion || 0) + 1,
    createdAt: existing?.createdAt || now,
    generatedAt: now,
    updatedAt: now
  };
  if (existing) {
    await collection.replaceOne({ _id: existing._id, userId: context.userId }, document);
  } else {
    try {
      await collection.insertOne(document);
    } catch (error) {
      if (error?.code !== 11000 || context.force) throw error;
      const cached = await collection.findOne({ userId: context.userId, requestHash });
      if (!cached) throw error;
      return publicRoadmap({ ...cached, stale: await context.isStale(cached) });
    }
  }
  return publicRoadmap({ ...document, stale: false });
}

function publicRoadmap(roadmap) {
  const { _id, userId: _userId, requestHash: _requestHash, sourceVersion: _sourceVersion, ...details } = roadmap;
  return { ...details, id: String(_id) };
}

export async function generateCareerRoadmap(user, input, options = {}) {
  validateResourceCatalog(courseCatalog);
  validateResourceCatalog(certificationCatalog);
  if (!user?.id || user.role && user.role !== 'STUDENT') {
    throw roadmapError('Career roadmaps are available to student accounts.', 'STUDENT_ACCESS_REQUIRED', 403);
  }
  const validated = validateInput(input);
  const dependencies = {
    findJob: options.findJob || findJob,
    analyzeJobDescription: options.analyzeJobDescription || ((description) =>
      analyzeJobDescription(description, requestGeminiJson, { requestId: options.requestId })),
    getStudentProfile: options.getStudentProfile || getStudentProfile,
    getStoredProfile: options.getStoredProfile || (async (userId) => (await getStudentProfilesCollection()).findOne({ userId })),
    ensureResumeAnalysis: options.ensureResumeAnalysis || ensureResumeAnalysis,
    generateJson: options.generateJson || requestGeminiJson,
    getRoadmaps: options.getRoadmaps || getCareerRoadmapsCollection
  };
  const [{ target, jdAnalysis }, evidence] = await Promise.all([
    resolveTarget(validated, dependencies),
    resolveEvidence(user, validated.evidenceMode, dependencies)
  ]);
  if (!evidence.skills.length) {
    throw roadmapError('No usable skills were found in the selected evidence source. Add canonical profile skills or use a successfully parsed resume.', 'ROADMAP_EVIDENCE_EMPTY', 409);
  }
  if (!jdAnalysis.requiredSkills.length && !jdAnalysis.preferredSkills.length) {
    throw roadmapError('The job description did not produce any supported skill requirements. Add more role detail and try again.', 'ROADMAP_REQUIREMENTS_EMPTY', 422);
  }
  const skillMatch = matchStudentToJd({ skills: evidence.skills }, jdAnalysis);
  skillMatch.partiallyDemonstrated = [];
  const gaps = uniqueSkills([...skillMatch.requiredMissing, ...skillMatch.preferredMissing])
    .sort((left, right) => skillPriorities[priorityForSkill(left, jdAnalysis)] - skillPriorities[priorityForSkill(right, jdAnalysis)]);
  const prioritizedGaps = gaps.map((skill) => ({
    skill,
    priority: priorityForSkill(skill, jdAnalysis),
    reason: `${priorityForSkill(skill, jdAnalysis)} priority based on the ${priorityForSkill(skill, jdAnalysis) === 'High' ? 'required' : 'preferred'} JD requirement.`
  }));
  const courses = recommendedResources(courseCatalog, prioritizedGaps, target, validated.preferences, 'course', validated.weeks, { logDiagnostics: true });
  const certifications = recommendedResources(certificationCatalog, prioritizedGaps, target, validated.preferences, 'certification', 4, { logDiagnostics: true });
  const context = {
    target,
    jdAnalysis,
    match: { ...skillMatch, _evidenceSkills: evidence.skills },
    evidenceMode: validated.evidenceMode,
    weeks: validated.weeks,
    preferences: validated.preferences,
    courses,
    certifications
  };
  const requestHash = inputKey({
    ...context,
    userId: user.id,
    sourceVersion: evidence.sourceVersion,
    jdHash: jobDescriptionHash(target.jobDescription)
  });
  const collection = await dependencies.getRoadmaps();
  if (!options.force) {
    const cached = await collection.findOne({ userId: user.id, requestHash });
    if (cached) return publicRoadmap({ ...cached, stale: false });
    const pending = generationInFlight.get(requestHash);
    if (pending) return pending;
  }
  const generation = (async () => {
    let generated;
    let repairInstruction = '';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const raw = await dependencies.generateJson(
          promptFor(context, repairInstruction),
          'Gemini returned no career roadmap.',
          { responseSchema: careerRoadmapResponseSchema }
        );
        generated = normalizeGenerated(raw, context);
        break;
      } catch (error) {
        if (error?.code === 'ROADMAP_AI_INVALID') {
          const diagnostic = error.diagnostic || { stage: 'roadmap-output-validation', path: '$', expected: 'valid roadmap output', actual: 'invalid output' };
          console.warn('[career-roadmap] Gemini output failed schema validation.', JSON.stringify({ ...diagnostic, attempt: attempt + 1 }));
          if (attempt === 0) {
            repairInstruction = JSON.stringify(diagnostic);
            continue;
          }
          throw roadmapError(
            'Roadmap generation returned invalid structured output after one correction attempt. Please retry.',
            'ROADMAP_AI_INVALID',
            502,
            diagnostic
          );
        }
        if (error?.code === 'GEMINI_INVALID_RESPONSE' || error?.code === 'GEMINI_TRUNCATED_RESPONSE') {
          const diagnostic = error.diagnostic || { stage: 'gemini-response-parse', path: '$', expected: 'structured JSON', actual: error.code };
          console.warn('[career-roadmap] Gemini response could not be parsed.', JSON.stringify({ ...diagnostic, attempt: attempt + 1 }));
          if (attempt === 0) {
            repairInstruction = JSON.stringify(diagnostic);
            continue;
          }
          throw roadmapError(
            'Roadmap generation returned invalid structured output after one correction attempt. Please retry.',
            'ROADMAP_AI_INVALID',
            502,
            diagnostic
          );
        }
        if (/\b429\b/.test(String(error?.message || ''))) {
          throw roadmapError('Roadmap generation is rate-limited right now. Wait briefly, then retry.', 'ROADMAP_AI_RATE_LIMITED', 429);
        }
        if (error?.code === 'GEMINI_SAFETY_BLOCKED') {
          throw roadmapError('Gemini could not generate this roadmap for the supplied content. Review the job description and retry.', 'ROADMAP_AI_BLOCKED', 422);
        }
        throw roadmapError('Career roadmap generation is temporarily unavailable. Please retry shortly.', 'ROADMAP_AI_UNAVAILABLE', 503);
      }
    }
    if (!generated) {
      throw roadmapError('Roadmap generation returned invalid structured output. Please retry.', 'ROADMAP_AI_INVALID', 502);
    }
    const isStale = options.isStale || (async () => false);
    return createRoadmapDocument({
      ...context,
      userId: user.id,
      sourceVersion: evidence.sourceVersion,
      jdHash: jobDescriptionHash(target.jobDescription),
      skillMatch,
      prioritizedGaps,
      getRoadmaps: dependencies.getRoadmaps,
      requestHash,
      force: Boolean(options.force),
      roadmapId: options.roadmapId,
      isStale
    }, generated);
  })();
  if (!options.force) generationInFlight.set(requestHash, generation);
  try {
    return await generation;
  } finally {
    if (generationInFlight.get(requestHash) === generation) generationInFlight.delete(requestHash);
  }
}

function priorityForSkill(skill, jdAnalysis) {
  return jdAnalysis.requiredSkills.some((item) => normalizeSkill(item) === normalizeSkill(skill)) ? 'High' : 'Medium';
}

export async function listCareerRoadmaps(userId, roadmapsCollection = getCareerRoadmapsCollection()) {
  const items = await (await roadmapsCollection).find({ userId }, {
    projection: { target: 1, evidenceMode: 1, weeks: 1, roadmapVersion: 1, generatedAt: 1, updatedAt: 1, skillMatch: 1 }
  }).sort({ updatedAt: -1 }).limit(30).toArray();
  return items.map((item) => publicRoadmap(item));
}

export async function getRoadmapEvidence(userId) {
  const [profile, storedProfile] = await Promise.all([
    getStudentProfile({ id: userId }),
    (async () => (await getStudentProfilesCollection()).findOne({ userId }))()
  ]);
  return {
    profileSkills: uniqueSkills(profile.skills),
    resumeAvailability: resumeAvailabilityState(storedProfile || {}),
    resumeName: profile.resume?.originalName || null
  };
}

export async function getOwnedCareerRoadmap(userId, roadmapId, roadmapsCollection = getCareerRoadmapsCollection(), options = {}) {
  if (typeof roadmapId !== 'string' || !/^[0-9a-f-]{36}$/i.test(roadmapId)) {
    throw roadmapError('Roadmap ID is invalid.', 'ROADMAP_NOT_FOUND', 404);
  }
  const collection = await roadmapsCollection;
  const roadmap = await collection.findOne({ _id: roadmapId, userId });
  if (!roadmap) throw roadmapError('That roadmap was not found.', 'ROADMAP_NOT_FOUND', 404);
  const profile = await (options.getStoredProfile || (async () => (await getStudentProfilesCollection()).findOne({ userId })))(userId);
  let currentSourceVersion = '';
  if (roadmap.evidenceMode === 'profile') {
    currentSourceVersion = profileSkillsVersion(uniqueSkills(profile?.skills));
  } else if (profile && resumeAvailabilityState(profile) === 'PARSED') {
    currentSourceVersion = typeof profile.resume?.sourceHash === 'string' ? profile.resume.sourceHash : '';
  }
  let currentJdHash = roadmap.jdHash;
  let targetMissing = false;
  if (roadmap.target?.jobId) {
    const job = await (options.findJob || findJob)(roadmap.target.jobId);
    targetMissing = !job || job.jobStatus !== 'PUBLISHED' || job.status !== 'active';
    if (job?.jobDescription?.length >= 50) currentJdHash = jobDescriptionHash(job.jobDescription);
    if (job && (job.role !== roadmap.target.role || job.companyName !== roadmap.target.companyName)) targetMissing = true;
  }
  return publicRoadmap({
    ...roadmap,
    stale: targetMissing || currentJdHash !== roadmap.jdHash || currentSourceVersion !== roadmap.sourceVersion
  });
}

export async function completeRoadmapTask(userId, roadmapId, taskId, completed, roadmapsCollection = getCareerRoadmapsCollection()) {
  if (typeof completed !== 'boolean') throw roadmapError('Task completion must be true or false.');
  if (typeof roadmapId !== 'string' || !/^[0-9a-f-]{36}$/i.test(roadmapId)
    || typeof taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(taskId)) {
    throw roadmapError('Roadmap or task ID is invalid.', 'ROADMAP_NOT_FOUND', 404);
  }
  const collection = await roadmapsCollection;
  const roadmap = await collection.findOne({ _id: roadmapId, userId });
  if (!roadmap) throw roadmapError('That roadmap was not found.', 'ROADMAP_NOT_FOUND', 404);
  const weeklyPlan = roadmap.weeklyPlan.map((week) => ({
    ...week,
    tasks: week.tasks.map((task) => task.id === taskId ? { ...task, completed } : task)
  }));
  if (!weeklyPlan.some((week) => week.tasks.some((task) => task.id === taskId))) {
    throw roadmapError('That task was not found in this roadmap.', 'ROADMAP_TASK_NOT_FOUND', 404);
  }
  await collection.updateOne({ _id: roadmapId, userId }, { $set: { weeklyPlan, updatedAt: new Date().toISOString() } });
  return publicRoadmap({ ...roadmap, weeklyPlan, updatedAt: new Date().toISOString() });
}

export async function saveResourceProgress(userId, resourceType, resourceId, input = {}, progressCollection = getStudentLearningProgressCollection()) {
  const catalog = resourceType === 'courses' ? courseById : resourceType === 'certifications' ? certificationById : null;
  const validStatuses = resourceType === 'courses' ? ['saved', 'in_progress', 'completed'] : ['interested', 'preparing', 'completed', 'obtained'];
  if (!catalog || !catalog.has(resourceId)) throw roadmapError('That catalog item was not found.', 'RESOURCE_NOT_FOUND', 404);
  const status = input.status || (resourceType === 'courses' ? 'saved' : 'interested');
  if (!validStatuses.includes(status)) throw roadmapError('Choose a valid learning progress status.');
  const collection = await progressCollection;
  const now = new Date().toISOString();
  const record = { userId, resourceType, resourceId, status, updatedAt: now };
  await collection.updateOne(
    { userId, resourceType, resourceId },
    { $set: record, $setOnInsert: { createdAt: now } },
    { upsert: true }
  );
  return record;
}

function catalogItemMatchesFilters(item, { skill, provider, difficulty, budget }) {
  if (!matchesSkillFilter(item.skills || [], skill)) return false;
  if (provider && !String(item.provider || item.issuer).toLowerCase().includes(provider)) return false;
  if (difficulty && item.difficulty && item.difficulty !== difficulty) return false;
  const priceStatus = item.priceStatus || item.costStatus;
  if (budget && budget !== 'ANY' && priceStatus && priceStatus !== budget) return false;
  return true;
}

export async function listResourceCatalog(userId, resourceType, filters = {}, progressCollection = getStudentLearningProgressCollection()) {
  const catalog = resourceType === 'courses' ? courseCatalog : resourceType === 'certifications' ? certificationCatalog : null;
  if (!catalog) throw roadmapError('Catalog type was not found.', 'RESOURCE_NOT_FOUND', 404);
  validateResourceCatalog(catalog);
  for (const field of ['skill', 'provider', 'difficulty', 'budget']) {
    if (filters[field] !== undefined && typeof filters[field] !== 'string') {
      throw roadmapError(`${field} must be a text filter.`);
    }
    if (typeof filters[field] === 'string' && filters[field].length > 120) {
      throw roadmapError(`${field} filter is too long.`);
    }
  }
  const skill = cleanText(filters.skill, 120);
  const provider = cleanText(filters.provider, 120).toLowerCase();
  const difficulty = cleanText(filters.difficulty, 40);
  const budget = cleanText(filters.budget, 20).toUpperCase();
  if (budget && !['ANY', 'FREE', 'PAID', 'UNVERIFIED'].includes(budget)) throw roadmapError('Choose a valid catalog budget filter.');
  if (difficulty && !catalog.some((item) => item.difficulty === difficulty)) throw roadmapError('Choose a supported difficulty filter.');
  const collection = await progressCollection;
  const progress = await collection.find({ userId, resourceType }).toArray();
  const progressById = new Map(progress.map((item) => [item.resourceId, item.status]));
  return catalog.filter((item) => catalogItemMatchesFilters(item, { skill, provider, difficulty, budget }))
    .map((item) => ({ ...item, progress: progressById.get(item.id) || null }));
}

export const __test = Object.freeze({
  validateInput,
  normalizeGenerated,
  profileSkillsVersion,
  recommendedResources,
  catalogItemMatchesFilters,
  recommendationResult,
  careerRoadmapResponseSchema
});
