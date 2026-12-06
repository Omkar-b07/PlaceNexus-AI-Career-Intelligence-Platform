import { normalizeContentProvenance } from './provenance.js';

const catalogTimestamp = '2026-12-04T00:00:00.000Z';

function curatedProvenance() {
  return normalizeContentProvenance({
    sourceTitle: 'PlaceX curated preparation taxonomy',
    publisher: 'PlaceX',
    accessedAt: catalogTimestamp,
    evidenceSummary: 'Curated preparation guidance. It is not a statement of a company vacancy, eligibility rule, salary, or recruitment stage.',
    verificationStatus: 'NEEDS_REVIEW'
  }, { now: catalogTimestamp });
}

function companyProvenance(sourceUrl, sourceTitle, publisher) {
  return normalizeContentProvenance({
    sourceUrl,
    sourceTitle,
    publisher,
    accessedAt: catalogTimestamp,
    evidenceSummary: 'Official career page used only to direct students to current company-published opportunities. PlaceX does not infer vacancies, eligibility, compensation, or hiring stages from this link.',
    verificationStatus: 'VERIFIED',
    verifiedBy: 'SYSTEM_CURATED',
    lastVerifiedAt: catalogTimestamp
  }, { now: catalogTimestamp });
}

export const initialIndustryDomains = Object.freeze([
  {
    id: 'software-and-it', title: 'Software and IT', accent: 'lime',
    description: 'Design, build, test, and operate dependable software products and digital services.',
    focusAreas: ['Application development', 'Cloud and platform basics', 'Reliable delivery']
  },
  {
    id: 'artificial-intelligence-and-data-science', title: 'AI and Data Science', accent: 'violet',
    description: 'Turn data into useful analysis, predictive models, and responsible AI-enabled products.',
    focusAreas: ['Data analysis', 'Machine learning', 'Model evaluation']
  },
  {
    id: 'electronics-and-embedded-systems', title: 'Electronics and Embedded Systems', accent: 'amber',
    description: 'Create hardware-aware systems that connect electronics, firmware, and real-world devices.',
    focusAreas: ['Embedded C/C++', 'Microcontrollers', 'Interfaces and debugging']
  },
  {
    id: 'vlsi-and-semiconductor', title: 'VLSI and Semiconductor', accent: 'rose',
    description: 'Prepare for digital design, verification, and semiconductor development fundamentals.',
    focusAreas: ['Digital design', 'HDL and verification', 'Timing fundamentals']
  },
  {
    id: 'telecommunications', title: 'Telecommunications', accent: 'sky',
    description: 'Understand communication systems, networks, and the engineering behind connected services.',
    focusAreas: ['Signals and systems', 'Wireless basics', 'Network protocols']
  },
  {
    id: 'electrical-and-power-systems', title: 'Electrical and Power Systems', accent: 'gold',
    description: 'Build practical grounding in electrical design, power systems, protection, and control.',
    focusAreas: ['Power systems', 'Electrical machines', 'Protection and control']
  },
  {
    id: 'robotics-and-automation', title: 'Robotics and Automation', accent: 'cyan',
    description: 'Combine sensing, control, software, and automation to build intelligent physical systems.',
    focusAreas: ['Control systems', 'Sensors and actuators', 'Industrial automation']
  },
  {
    id: 'mechanical-and-automotive', title: 'Mechanical and Automotive', accent: 'orange',
    description: 'Explore product engineering and automotive systems through core mechanical principles.',
    focusAreas: ['Vehicle systems', 'Thermal and design basics', 'Engineering analysis']
  },
  {
    id: 'manufacturing-and-production', title: 'Manufacturing and Production', accent: 'teal',
    description: 'Prepare for process-focused engineering, quality, operations, and production improvement.',
    focusAreas: ['Production processes', 'Quality tools', 'Operations improvement']
  },
  {
    id: 'mechanical-design', title: 'Mechanical Design', accent: 'indigo',
    description: 'Develop design thinking for components, assemblies, modelling, and manufacturability.',
    focusAreas: ['CAD fundamentals', 'Materials and tolerances', 'Design for manufacture']
  },
  {
    id: 'civil-and-construction', title: 'Civil and Construction', accent: 'green',
    description: 'Build preparation around site engineering, construction methods, and project coordination.',
    focusAreas: ['Construction methods', 'Estimation basics', 'Site coordination']
  },
  {
    id: 'structural-and-infrastructure-engineering', title: 'Structural and Infrastructure Engineering', accent: 'blue',
    description: 'Focus on structural behaviour, infrastructure delivery, and engineering documentation.',
    focusAreas: ['Structural analysis', 'Materials and loads', 'Infrastructure systems']
  }
].map((domain) => Object.freeze({ ...domain, active: true, provenance: curatedProvenance() })));

function role(id, domainId, title, description, responsibilities, requiredSkills, recommendedTopics, interviewTopics, preparationPath, recommendedModules) {
  return Object.freeze({
    id, domainId, title, description, responsibilities, requiredSkills, recommendedTopics, interviewTopics, preparationPath, recommendedModules,
    active: true,
    provenance: curatedProvenance()
  });
}

const foundationPath = (first, second, third) => [
  { title: 'Build the foundation', detail: first },
  { title: 'Show applied evidence', detail: second },
  { title: 'Practice your explanation', detail: third }
];

export const initialIndustryJobRoles = Object.freeze([
  role('software-engineer', 'software-and-it', 'Software Engineer', 'Build and improve software features with attention to correctness, maintainability, and users.', ['Implement and test features', 'Work with APIs and data', 'Explain technical trade-offs'], ['Data Structures and Algorithms', 'Java or Python', 'Git', 'SQL', 'REST API'], ['DSA', 'Object-oriented programming', 'Databases', 'Operating systems'], ['Problem solving', 'Project walkthrough', 'API and database choices'], foundationPath('Practice language fundamentals, DSA, and SQL regularly.', 'Build one end-to-end project with a readable README and tests.', 'Use Interview Prep to describe your contribution and trade-offs.'), ['dsa', 'interview', 'careerRoadmap']),
  role('full-stack-developer', 'software-and-it', 'Full Stack Developer', 'Create connected user experiences and backend services for web applications.', ['Build accessible interfaces', 'Design service APIs', 'Connect application data safely'], ['HTML', 'CSS', 'React', 'Node.js', 'Express.js', 'MongoDB'], ['Frontend state', 'REST API design', 'Authentication basics', 'Database modelling'], ['Project architecture', 'Frontend decisions', 'Backend validation'], foundationPath('Strengthen JavaScript/TypeScript, React, and API fundamentals.', 'Ship a small full-stack project with deployed documentation.', 'Prepare concise stories about design choices and debugging.'), ['dsa', 'interview', 'careerRoadmap']),
  role('cloud-platform-engineer', 'software-and-it', 'Cloud and Platform Engineer', 'Support reliable application delivery through cloud, automation, and operational fundamentals.', ['Automate repeatable workflows', 'Understand deployment environments', 'Observe and troubleshoot services'], ['Linux', 'Docker', 'Cloud Computing', 'Git', 'CI/CD'], ['Networking basics', 'Containers', 'Deployment pipelines', 'Monitoring fundamentals'], ['Incident reasoning', 'Automation examples', 'System reliability'], foundationPath('Learn Linux, networking, Git, and container basics.', 'Containerize a small service and document deployment steps.', 'Practice explaining a failure investigation clearly.'), ['interview', 'careerRoadmap']),
  role('data-analyst', 'artificial-intelligence-and-data-science', 'Data Analyst', 'Convert questions into well-structured analysis and clearly communicated insights.', ['Clean and explore data', 'Create defensible visual analysis', 'Communicate findings and limitations'], ['Python', 'SQL', 'Excel', 'Pandas', 'Data Visualization'], ['SQL queries', 'Data cleaning', 'Descriptive statistics', 'Dashboard storytelling'], ['Analysis walkthrough', 'Metric choices', 'Data-quality checks'], foundationPath('Practice SQL, spreadsheets, and Python data handling.', 'Publish a small analysis with clear questions, charts, and limitations.', 'Rehearse explaining what the data does and does not show.'), ['aptitude', 'interview', 'careerRoadmap']),
  role('machine-learning-engineer', 'artificial-intelligence-and-data-science', 'Machine Learning Engineer', 'Build and evaluate data-driven models while communicating their practical limits.', ['Prepare reproducible model workflows', 'Evaluate model quality', 'Collaborate on product-facing AI features'], ['Python', 'Scikit-learn', 'Pandas', 'NumPy', 'Machine Learning'], ['Feature engineering', 'Model evaluation', 'Bias and variance', 'Deployment concepts'], ['Model evaluation', 'Project trade-offs', 'Responsible AI basics'], foundationPath('Strengthen Python, statistics, and model evaluation basics.', 'Build a reproducible model project with an honest evaluation section.', 'Practice defending metrics, assumptions, and limitations.'), ['dsa', 'interview', 'careerRoadmap']),
  role('embedded-systems-engineer', 'electronics-and-embedded-systems', 'Embedded Systems Engineer', 'Develop reliable firmware and hardware-aware features for connected products.', ['Write and debug firmware', 'Work with peripherals and protocols', 'Validate behaviour on hardware'], ['C', 'Embedded Systems', 'Microcontrollers', 'UART', 'SPI', 'I2C'], ['C programming', 'Microcontroller architecture', 'Serial protocols', 'Debugging methods'], ['Hardware-software debugging', 'Protocol choices', 'Project walkthrough'], foundationPath('Revise C, digital electronics, and microcontroller fundamentals.', 'Build a documented sensor or control prototype.', 'Prepare a clear hardware-debugging story.'), ['interview', 'careerRoadmap']),
  role('vlsi-design-engineer', 'vlsi-and-semiconductor', 'VLSI Design Engineer', 'Contribute to digital design work through sound logic, HDL, and verification foundations.', ['Translate requirements into logic', 'Write and review HDL', 'Reason about timing and verification'], ['Digital Electronics', 'Verilog', 'VLSI Design', 'Computer Architecture'], ['Combinational and sequential logic', 'Verilog basics', 'Finite state machines', 'Timing concepts'], ['Digital design reasoning', 'HDL walkthrough', 'Verification basics'], foundationPath('Revisit digital logic, architecture, and HDL syntax.', 'Create a small Verilog design with a simple testbench.', 'Practice stepping through timing and state-machine decisions.'), ['aptitude', 'interview', 'careerRoadmap']),
  role('wireless-network-engineer', 'telecommunications', 'Wireless and Network Engineer', 'Work on communication-system and network fundamentals for connected services.', ['Analyze communication-system behaviour', 'Reason about protocol layers', 'Document network troubleshooting'], ['Computer Networks', 'Signals and Systems', 'MATLAB', 'Python'], ['Communication basics', 'Network layers', 'Wireless fundamentals', 'Signal processing basics'], ['Protocol reasoning', 'Network troubleshooting', 'Technical fundamentals'], foundationPath('Refresh signals, communication, and networking concepts.', 'Create a concise network or communication-system mini-study.', 'Practice explaining a layered troubleshooting approach.'), ['aptitude', 'interview', 'careerRoadmap']),
  role('power-systems-engineer', 'electrical-and-power-systems', 'Power Systems Engineer', 'Apply electrical engineering fundamentals to generation, protection, distribution, and control contexts.', ['Analyze electrical systems', 'Work with drawings and specifications', 'Communicate safety-aware engineering decisions'], ['Electrical Machines', 'Power Systems', 'MATLAB/Simulink', 'Control Systems'], ['Power generation and distribution', 'Protection basics', 'Electrical machines', 'Load flow concepts'], ['Core electrical concepts', 'Safety-aware reasoning', 'Project explanation'], foundationPath('Strengthen machines, power systems, and control-system fundamentals.', 'Document a small simulation or system-analysis exercise.', 'Practice explaining assumptions and safe engineering choices.'), ['aptitude', 'interview', 'careerRoadmap']),
  role('robotics-automation-engineer', 'robotics-and-automation', 'Robotics and Automation Engineer', 'Combine controls, sensors, and software thinking to automate physical workflows.', ['Integrate sensing and control', 'Prototype automation behaviour', 'Troubleshoot system interactions'], ['Control Systems', 'Python', 'Embedded Systems', 'Arduino', 'MATLAB/Simulink'], ['Feedback control', 'Sensors and actuators', 'PLC concepts', 'Robot kinematics basics'], ['Control-system reasoning', 'Prototype walkthrough', 'Failure diagnosis'], foundationPath('Revisit control, electronics, and programming fundamentals.', 'Build or simulate one sensor-to-actuator workflow.', 'Prepare to explain inputs, outputs, feedback, and faults.'), ['interview', 'careerRoadmap']),
  role('automotive-engineer', 'mechanical-and-automotive', 'Automotive Engineer', 'Contribute to vehicle-focused engineering through mechanical systems, testing, and product reasoning.', ['Analyze vehicle-system behaviour', 'Support design validation', 'Document engineering findings'], ['Mechanical Engineering', 'MATLAB/Simulink', 'CAD', 'Engineering Drawing'], ['Vehicle systems', 'Thermal basics', 'Materials', 'Testing and validation'], ['System fundamentals', 'Test reasoning', 'Engineering project walkthrough'], foundationPath('Revisit mechanical foundations and vehicle-system concepts.', 'Create a focused design or analysis case study.', 'Practice explaining a validation decision and its evidence.'), ['aptitude', 'interview', 'careerRoadmap']),
  role('manufacturing-engineer', 'manufacturing-and-production', 'Manufacturing Engineer', 'Improve production processes through practical process, quality, and operations thinking.', ['Study process flow and constraints', 'Support quality improvement', 'Communicate measurable changes'], ['Manufacturing Processes', 'Quality Control', 'AutoCAD', 'Excel'], ['Production planning', 'Lean basics', 'Quality tools', 'Process capability'], ['Process-improvement case', 'Quality reasoning', 'Shop-floor communication'], foundationPath('Build fundamentals in manufacturing processes and quality tools.', 'Document a process-improvement case with measures and assumptions.', 'Practice explaining root cause, countermeasure, and result.'), ['aptitude', 'interview', 'careerRoadmap']),
  role('mechanical-design-engineer', 'mechanical-design', 'Mechanical Design Engineer', 'Develop components and assemblies with attention to function, tolerance, and manufacturability.', ['Create and review design concepts', 'Interpret drawings and tolerances', 'Coordinate design-for-manufacture choices'], ['CAD', 'Engineering Drawing', 'Materials Science', 'Finite Element Analysis'], ['CAD modelling', 'GD&T basics', 'Materials selection', 'Design for manufacture'], ['Design trade-offs', 'Drawing interpretation', 'Portfolio walkthrough'], foundationPath('Practice CAD, drawings, materials, and tolerance fundamentals.', 'Build a documented component or assembly portfolio piece.', 'Explain functional requirements, constraints, and trade-offs.'), ['interview', 'careerRoadmap']),
  role('civil-site-engineer', 'civil-and-construction', 'Civil Site Engineer', 'Coordinate construction execution with attention to drawings, quality, safety, and progress.', ['Interpret drawings and plans', 'Coordinate site activities', 'Track quality and progress'], ['AutoCAD', 'Surveying', 'Construction Management', 'Excel'], ['Construction materials', 'Quantity basics', 'Site planning', 'Quality and safety'], ['Site scenario reasoning', 'Drawing and quantity discussion', 'Project coordination'], foundationPath('Refresh construction methods, materials, and drawing interpretation.', 'Prepare a small site-planning or quantity-estimation case.', 'Practice clear, safety-aware project communication.'), ['aptitude', 'interview', 'careerRoadmap']),
  role('structural-engineer', 'structural-and-infrastructure-engineering', 'Structural Engineer', 'Apply structural behaviour and documentation fundamentals to safe infrastructure design work.', ['Reason about loads and structural response', 'Work with design documentation', 'Communicate design assumptions'], ['Structural Analysis', 'RCC Design', 'Steel Design', 'AutoCAD'], ['Loads and combinations', 'Structural analysis', 'RCC and steel basics', 'Design documentation'], ['Structural fundamentals', 'Assumption checks', 'Design discussion'], foundationPath('Revisit loads, analysis, and basic design principles.', 'Create a small worked structural-analysis or design note.', 'Practice explaining assumptions, checks, and limitations.'), ['aptitude', 'interview', 'careerRoadmap'])
]);

function company(id, name, domainIds, relevantRoleIds, description, careerPageUrl, sourceTitle, publisher) {
  return Object.freeze({
    id, name, domainIds, relevantRoleIds, description, careerPageUrl, active: true,
    provenance: companyProvenance(careerPageUrl, sourceTitle, publisher)
  });
}

export const initialIndustryCompanies = Object.freeze([
  company('tata-consultancy-services', 'Tata Consultancy Services', ['software-and-it', 'artificial-intelligence-and-data-science'], ['software-engineer', 'full-stack-developer', 'cloud-platform-engineer', 'data-analyst'], 'Official careers portal for a technology-services company. Explore the official portal for current opportunities and role details.', 'https://www.tcs.com/careers', 'TCS Careers', 'Tata Consultancy Services'),
  company('nvidia', 'NVIDIA', ['artificial-intelligence-and-data-science', 'electronics-and-embedded-systems', 'vlsi-and-semiconductor'], ['machine-learning-engineer', 'embedded-systems-engineer', 'vlsi-design-engineer'], 'Official careers portal for NVIDIA. The link is provided for students to review current company-published opportunities.', 'https://jobs.nvidia.com/', 'NVIDIA Careers', 'NVIDIA'),
  company('qualcomm', 'Qualcomm', ['electronics-and-embedded-systems', 'vlsi-and-semiconductor', 'telecommunications'], ['embedded-systems-engineer', 'vlsi-design-engineer', 'wireless-network-engineer'], 'Official careers portal for Qualcomm. PlaceX links to the company source rather than inferring active openings.', 'https://www.qualcomm.com/company/careers', 'Qualcomm Careers', 'Qualcomm'),
  company('siemens', 'Siemens', ['electrical-and-power-systems', 'robotics-and-automation', 'electronics-and-embedded-systems'], ['power-systems-engineer', 'robotics-automation-engineer', 'embedded-systems-engineer'], 'Official careers portal for Siemens. Review the official listing for current roles and application guidance.', 'https://www.siemens.com/en-gb/company/jobs/', 'Siemens Jobs & Careers', 'Siemens'),
  company('bosch-india', 'Bosch in India', ['electronics-and-embedded-systems', 'mechanical-and-automotive', 'manufacturing-and-production'], ['embedded-systems-engineer', 'automotive-engineer', 'manufacturing-engineer'], 'Official Bosch India careers portal. The company page is the source of record for current job information.', 'https://www.bosch.in/careers/', 'Bosch in India Careers', 'Bosch'),
  company('tata-motors', 'Tata Motors', ['mechanical-and-automotive', 'manufacturing-and-production', 'mechanical-design'], ['automotive-engineer', 'manufacturing-engineer', 'mechanical-design-engineer'], 'Official Tata Motors careers portal. Current openings, if any, must be checked directly on the company page.', 'https://www.tatamotors.com/careers/', 'Tata Motors Careers', 'Tata Motors'),
  company('larsen-and-toubro', 'Larsen & Toubro', ['civil-and-construction', 'structural-and-infrastructure-engineering', 'electrical-and-power-systems'], ['civil-site-engineer', 'structural-engineer', 'power-systems-engineer'], 'Official L&T careers portal. PlaceX presents a verified source link without asserting current recruitment details.', 'https://www.larsentoubro.com/corporate/careers', 'L&T Corporate Careers', 'Larsen & Toubro')
]);
