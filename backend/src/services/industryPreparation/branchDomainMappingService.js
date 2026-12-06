import { getBranchDomainMappingsCollection } from '../database.js';
import { getBranchDefinition, getDomainDefinition, initialBranchDomainMappings } from './branchDomainCatalog.js';

function mappingError(message, code = 'INVALID_BRANCH_DOMAIN_MAPPING', statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function own(object, key) {
  return Object.prototype.hasOwnProperty.call(object || {}, key);
}

function optionalText(value, label, maximumLength = 1000) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw mappingError(`${label} must be text.`);
  return value.trim().slice(0, maximumLength);
}

function actorId(actor) {
  const id = String(actor?.id || '').trim();
  if (!id) throw mappingError('An authenticated administrator is required.', 'AUTHENTICATION_REQUIRED', 401);
  return id;
}

function timestamp() {
  return new Date().toISOString();
}

export function normalizeMappingIdentifiers(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw mappingError('Mapping data must be an object.');
  }
  const branchId = String(input.branchId || '').trim();
  const domainId = String(input.domainId || '').trim();
  if (!getBranchDefinition(branchId)) throw mappingError('Choose a valid branch identifier.');
  if (!getDomainDefinition(domainId)) throw mappingError('Choose a valid domain identifier.');
  return { branchId, domainId };
}

export function normalizeMappingInput(input) {
  const identifiers = normalizeMappingIdentifiers(input);
  const normalized = { ...identifiers };
  if (own(input, 'active')) {
    if (typeof input.active !== 'boolean') throw mappingError('active must be true or false.');
    normalized.active = input.active;
  }
  if (own(input, 'administrativeNote')) {
    normalized.administrativeNote = optionalText(input.administrativeNote, 'administrativeNote');
  }
  return normalized;
}

function publicMapping(document) {
  const branch = getBranchDefinition(document.branchId);
  const domain = getDomainDefinition(document.domainId);
  return {
    id: `${document.branchId}:${document.domainId}`,
    branch: { id: document.branchId, label: branch?.label || document.branchId },
    domain: { id: document.domainId, label: domain?.label || document.domainId },
    active: document.active === true,
    administrativeNote: document.administrativeNote || '',
    createdAt: document.createdAt || null,
    createdBy: document.createdBy || null,
    updatedAt: document.updatedAt || null,
    updatedBy: document.updatedBy || null
  };
}

export async function listBranchDomainMappings({ collection = getBranchDomainMappingsCollection() } = {}) {
  const mappings = await collection;
  const documents = await mappings.find({}).sort({ branchId: 1, domainId: 1 }).toArray();
  return documents.map(publicMapping);
}

export async function upsertBranchDomainMapping(input, actor, { collection = getBranchDomainMappingsCollection() } = {}) {
  const normalized = normalizeMappingInput(input);
  const mappings = await collection;
  const filter = { branchId: normalized.branchId, domainId: normalized.domainId };
  const existing = await mappings.findOne(filter);
  const now = timestamp();
  const id = actorId(actor);
  const changes = { updatedAt: now, updatedBy: id };

  if (own(normalized, 'active')) changes.active = normalized.active;
  if (own(normalized, 'administrativeNote')) changes.administrativeNote = normalized.administrativeNote;
  if (!existing && !own(normalized, 'active')) changes.active = true;

  await mappings.updateOne(filter, {
    $set: changes,
    $setOnInsert: { ...filter, createdAt: now, createdBy: id }
  }, { upsert: true });

  return publicMapping(await mappings.findOne(filter));
}

export async function setBranchDomainMappingStatus(input, active, actor, { collection = getBranchDomainMappingsCollection() } = {}) {
  const identifiers = normalizeMappingIdentifiers(input);
  if (typeof active !== 'boolean') throw mappingError('active must be true or false.');
  const mappings = await collection;
  const result = await mappings.updateOne(identifiers, {
    $set: { active, updatedAt: timestamp(), updatedBy: actorId(actor) }
  });
  if (Number(result?.matchedCount || 0) !== 1) {
    throw mappingError('The branch-domain mapping was not found.', 'BRANCH_DOMAIN_MAPPING_NOT_FOUND', 404);
  }
  return publicMapping(await mappings.findOne(identifiers));
}

/**
 * Seeds only missing initial mappings. Existing records are deliberately left
 * untouched so repeated execution cannot overwrite TPO/ADMIN decisions.
 */
export async function seedInitialBranchDomainMappings({ collection = getBranchDomainMappingsCollection(), now = timestamp() } = {}) {
  const mappings = await collection;
  let inserted = 0;
  let existing = 0;
  for (const { branchId, domainId } of initialBranchDomainMappings) {
    const result = await mappings.updateOne(
      { branchId, domainId },
      {
        $setOnInsert: {
          branchId,
          domainId,
          active: true,
          administrativeNote: '',
          createdAt: now,
          updatedAt: now,
          createdBy: 'SYSTEM_SEED',
          updatedBy: 'SYSTEM_SEED'
        }
      },
      { upsert: true }
    );
    if (Number(result?.upsertedCount || 0) === 1) inserted += 1;
    else existing += 1;
  }
  return { total: initialBranchDomainMappings.length, inserted, existing };
}
