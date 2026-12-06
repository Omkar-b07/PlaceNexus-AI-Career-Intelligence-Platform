import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const profileCatalog = require('../../../../shared/profileCatalog.json');

export const branchOptions = Object.freeze(profileCatalog.branchOptions.map(({ value, label }) => Object.freeze({
  id: value,
  label
})));

const branchesById = new Map(branchOptions.map((branch) => [branch.id, branch]));

export const domainDefinitions = Object.freeze([
  { id: 'software-and-it', label: 'Software and IT' },
  { id: 'artificial-intelligence-and-data-science', label: 'Artificial Intelligence and Data Science' },
  { id: 'electronics-and-embedded-systems', label: 'Electronics and Embedded Systems' },
  { id: 'vlsi-and-semiconductor', label: 'VLSI and Semiconductor' },
  { id: 'telecommunications', label: 'Telecommunications' },
  { id: 'electrical-and-power-systems', label: 'Electrical and Power Systems' },
  { id: 'robotics-and-automation', label: 'Robotics and Automation' },
  { id: 'mechanical-and-automotive', label: 'Mechanical and Automotive' },
  { id: 'manufacturing-and-production', label: 'Manufacturing and Production' },
  { id: 'mechanical-design', label: 'Mechanical Design' },
  { id: 'civil-and-construction', label: 'Civil and Construction' },
  { id: 'structural-and-infrastructure-engineering', label: 'Structural and Infrastructure Engineering' },
  // These foundation domains are explicitly required by the approved initial
  // mappings. They are kept in the same catalog so identifiers remain stable.
  { id: 'computing-fundamentals', label: 'Computing Fundamentals' },
  { id: 'cloud-and-networking', label: 'Cloud and Networking' },
  { id: 'software-foundations', label: 'Software Foundations' },
  { id: 'control-systems', label: 'Control Systems' }
].map((domain) => Object.freeze(domain)));

const domainsById = new Map(domainDefinitions.map((domain) => [domain.id, domain]));

export function getBranchDefinition(branchId) {
  return branchesById.get(String(branchId || '').trim()) || null;
}

export function getDomainDefinition(domainId) {
  return domainsById.get(String(domainId || '').trim()) || null;
}

function mappings(branchId, domainIds) {
  if (!getBranchDefinition(branchId)) throw new Error(`Unknown branch mapping identifier: ${branchId}`);
  return domainIds.map((domainId) => {
    if (!getDomainDefinition(domainId)) throw new Error(`Unknown domain mapping identifier: ${domainId}`);
    return Object.freeze({ branchId, domainId });
  });
}

export const initialBranchDomainMappings = Object.freeze([
  ...mappings('computer-science-engineering', ['software-and-it', 'computing-fundamentals']),
  ...mappings('information-technology', ['software-and-it', 'cloud-and-networking']),
  ...mappings('artificial-intelligence-and-data-science', ['artificial-intelligence-and-data-science', 'software-foundations']),
  ...mappings('artificial-intelligence-and-machine-learning', ['artificial-intelligence-and-data-science', 'software-foundations']),
  ...mappings('electronics-and-computer-engineering', ['software-and-it', 'electronics-and-embedded-systems']),
  ...mappings('electronics-and-telecommunication-engineering', ['electronics-and-embedded-systems', 'vlsi-and-semiconductor', 'telecommunications']),
  ...mappings('electrical-engineering', ['electrical-and-power-systems', 'control-systems']),
  ...mappings('robotics-and-automation', ['robotics-and-automation', 'electronics-and-embedded-systems', 'control-systems']),
  ...mappings('mechanical-engineering', ['mechanical-and-automotive', 'manufacturing-and-production', 'mechanical-design']),
  ...mappings('civil-engineering', ['civil-and-construction', 'structural-and-infrastructure-engineering'])
]);
