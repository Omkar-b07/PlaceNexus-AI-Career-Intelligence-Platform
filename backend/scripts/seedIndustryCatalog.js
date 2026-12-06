import { seedInitialIndustryCatalog } from '../src/services/industryPreparation/industryCatalogSeedService.js';

try {
  const result = await seedInitialIndustryCatalog();
  console.log(`Industry catalog seed completed: ${result.industries.inserted} industries, ${result.jobRoles.inserted} job roles, ${result.companies.inserted} companies inserted.`);
  console.log(`Existing records preserved: ${result.industries.existing} industries, ${result.jobRoles.existing} job roles, ${result.companies.existing} companies.`);
  process.exit(0);
} catch (error) {
  console.error(`Industry catalog seed failed: ${error.message}`);
  process.exit(1);
}
