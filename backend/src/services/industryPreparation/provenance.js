export const verificationStatuses = Object.freeze(['VERIFIED', 'NEEDS_REVIEW', 'UNVERIFIED', 'OUTDATED']);

function provenanceError(message) {
  const error = new Error(message);
  error.code = 'INVALID_CONTENT_PROVENANCE';
  error.statusCode = 400;
  return error;
}

function text(value, field, maximumLength) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw provenanceError(`${field} must be text.`);
  return value.trim().slice(0, maximumLength);
}

function isoTimestamp(value, field) {
  const candidate = text(value, field, 80);
  if (!candidate) return '';
  const date = new Date(candidate);
  if (Number.isNaN(date.getTime())) throw provenanceError(`${field} must be a valid timestamp.`);
  return date.toISOString();
}

function sourceUrl(value) {
  const candidate = text(value, 'sourceUrl', 2000);
  if (!candidate) return '';
  let parsed;
  try { parsed = new URL(candidate); } catch { throw provenanceError('sourceUrl must be a valid http or https URL.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
    throw provenanceError('sourceUrl must be a valid http or https URL without embedded credentials.');
  }
  return parsed.toString();
}

/**
 * Shared normalization for future industry/company/job-role/recruitment
 * documents. The caller should set this value on every content revision.
 */
export function normalizeContentProvenance(input, { now = new Date().toISOString() } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw provenanceError('Content provenance must be an object.');
  }
  const verificationStatus = text(input.verificationStatus || 'UNVERIFIED', 'verificationStatus', 40);
  if (!verificationStatuses.includes(verificationStatus)) {
    throw provenanceError(`verificationStatus must be one of: ${verificationStatuses.join(', ')}.`);
  }

  const provenance = {
    sourceUrl: sourceUrl(input.sourceUrl),
    sourceTitle: text(input.sourceTitle, 'sourceTitle', 240),
    publisher: text(input.publisher, 'publisher', 160),
    accessedAt: isoTimestamp(input.accessedAt, 'accessedAt'),
    evidenceSummary: text(input.evidenceSummary, 'evidenceSummary', 2000),
    verificationStatus,
    verifiedBy: text(input.verifiedBy, 'verifiedBy', 160),
    lastVerifiedAt: isoTimestamp(input.lastVerifiedAt, 'lastVerifiedAt'),
    revisionTimestamp: isoTimestamp(now, 'revisionTimestamp')
  };

  if (verificationStatus === 'VERIFIED') {
    for (const field of ['sourceUrl', 'sourceTitle', 'publisher', 'accessedAt', 'evidenceSummary', 'verifiedBy', 'lastVerifiedAt']) {
      if (!provenance[field]) throw provenanceError(`${field} is required when verificationStatus is VERIFIED.`);
    }
  }
  return provenance;
}

export function assertVerifiedContentProvenance(provenance) {
  const normalized = normalizeContentProvenance(provenance, { now: provenance?.revisionTimestamp || new Date().toISOString() });
  if (normalized.verificationStatus !== 'VERIFIED') {
    throw provenanceError('Student-visible verified catalog content must have verificationStatus VERIFIED.');
  }
  return normalized;
}
