import {
  getIndustryCompaniesCollection,
  getIndustryDomainsCollection,
  getIndustryJobRolesCollection
} from '../database.js';
import { initialIndustryCompanies, initialIndustryDomains, initialIndustryJobRoles } from './initialIndustryCatalog.js';

async function seedCollection(collection, documents, now) {
  let inserted = 0;
  let existing = 0;
  for (const document of documents) {
    const result = await collection.updateOne(
      { id: document.id },
      {
        $setOnInsert: {
          ...document,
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
  return { total: documents.length, inserted, existing };
}

/** Creates only missing MVP catalog records and never replaces curated admin edits. */
export async function seedInitialIndustryCatalog({
  industriesCollection = getIndustryDomainsCollection(),
  rolesCollection = getIndustryJobRolesCollection(),
  companiesCollection = getIndustryCompaniesCollection(),
  now = new Date().toISOString()
} = {}) {
  const [industries, roles, companies] = await Promise.all([industriesCollection, rolesCollection, companiesCollection]);
  const [industryStats, roleStats, companyStats] = await Promise.all([
    seedCollection(industries, initialIndustryDomains, now),
    seedCollection(roles, initialIndustryJobRoles, now),
    seedCollection(companies, initialIndustryCompanies, now)
  ]);
  return { industries: industryStats, jobRoles: roleStats, companies: companyStats };
}
