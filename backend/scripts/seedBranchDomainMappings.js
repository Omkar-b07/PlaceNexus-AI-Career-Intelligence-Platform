import { seedInitialBranchDomainMappings } from '../src/services/industryPreparation/branchDomainMappingService.js';

try {
  const result = await seedInitialBranchDomainMappings();
  console.log(`Branch-domain seed completed: ${result.inserted} inserted, ${result.existing} already present, ${result.total} total initial mappings.`);
  // database.js intentionally owns a long-lived application client. This is a
  // one-off CLI process, so terminate only after the awaited write completes.
  process.exit(0);
} catch (error) {
  console.error(`Branch-domain seed failed: ${error.message}`);
  process.exit(1);
}
