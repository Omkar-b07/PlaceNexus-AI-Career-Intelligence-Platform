const aptitude = [
  { id:'apt-percent-1', category:'Quantitative Aptitude', topic:'Percentages', subtopic:'Percentage increase', type:'mcq', difficulty:'Beginner', question:'A value increases from 80 to 100. What is the percentage increase?', options:['20%','25%','30%','40%'], correctAnswer:'25%', explanation:'Percentage increase = (100 - 80) / 80 × 100 = 25%.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-profit-1', category:'Quantitative Aptitude', topic:'Profit and Loss', subtopic:'Profit percentage', type:'mcq', difficulty:'Beginner', question:'A product costs ₹400 and sells for ₹500. What is the profit as a percentage of cost?', options:['20%','25%','30%','50%'], correctAnswer:'25%', explanation:'Profit = 100. Profit percentage = 100 / 400 × 100 = 25%.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-ratio-1', category:'Quantitative Aptitude', topic:'Ratio and Proportion', subtopic:'Division in ratio', type:'mcq', difficulty:'Intermediate', question:'Divide 60 in the ratio 2:3. What is the smaller share?', options:['24','20','30','18'], correctAnswer:'24', explanation:'Five parts equal 60, so one part is 12. The smaller share is 2 × 12 = 24.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-average-1', category:'Quantitative Aptitude', topic:'Averages', subtopic:'Mean', type:'mcq', difficulty:'Beginner', question:'The average of 10, 12, 14, and 16 is:', options:['12','13','14','15'], correctAnswer:'13', explanation:'The sum is 52 and there are 4 values, so 52 / 4 = 13.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-si-1', category:'Quantitative Aptitude', topic:'Simple Interest', subtopic:'Annual interest', type:'mcq', difficulty:'Beginner', question:'At 10% simple interest, how much interest is earned on ₹1,000 in 2 years?', options:['₹100','₹200','₹210','₹220'], correctAnswer:'₹200', explanation:'Simple interest = PRT / 100 = 1000 × 10 × 2 / 100 = ₹200.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-work-1', category:'Quantitative Aptitude', topic:'Time and Work', subtopic:'Combined work', type:'mcq', difficulty:'Intermediate', question:'A can finish a job in 10 days and B in 20 days. At their constant individual rates, how many days will they take together, rounded to two decimal places?', options:['6','6.67','7','15'], correctAnswer:'6.67', explanation:'Combined rate = 1/10 + 1/20 = 3/20 work per day. Time = 20/3 ≈ 6.67 days.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-speed-1', category:'Quantitative Aptitude', topic:'Time, Speed and Distance', subtopic:'Uniform speed', type:'mcq', difficulty:'Beginner', question:'A train travels 180 km in 3 hours. What is its average speed?', options:['45 km/h','60 km/h','90 km/h','180 km/h'], correctAnswer:'60 km/h', explanation:'Speed = distance / time = 180 / 3 = 60 km/h.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-series-1', category:'Logical Reasoning', topic:'Number and Alphabet Series', subtopic:'Increasing even differences', type:'mcq', difficulty:'Beginner', question:'The increments in 2, 6, 12, 20, 30 are consecutive even numbers. What is the next term?', options:['40','42','44','36'], correctAnswer:'42', explanation:'The differences are 4, 6, 8, 10, so the next difference is 12 and 30 + 12 = 42.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-coding-1', category:'Logical Reasoning', topic:'Coding and Decoding', subtopic:'Letter shift', type:'mcq', difficulty:'Intermediate', question:'If BOOK is coded as CPPL by shifting every letter forward by one, how is PEN coded?', options:['QFO','QEP','OFM','RGP'], correctAnswer:'QFO', explanation:'Each letter moves one position forward: P→Q, E→F, N→O.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-direction-1', category:'Logical Reasoning', topic:'Direction Sense', subtopic:'Displacement', type:'mcq', difficulty:'Intermediate', question:'A person walks 3 km north, then 4 km east. How far is the person from the start?', options:['5 km','7 km','1 km','12 km'], correctAnswer:'5 km', explanation:'The north and east legs form a 3-4-5 right triangle, so displacement is 5 km.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-odd-1', category:'Logical Reasoning', topic:'Classification and Odd One Out', subtopic:'Category', type:'mcq', difficulty:'Beginner', question:'Which of these languages is used to mark up a web page’s structure?', options:['Java','Python','JavaScript','HTML'], correctAnswer:'HTML', explanation:'Java, Python, and JavaScript are programming languages; HTML is a markup language.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-synonym-1', category:'Verbal Ability', topic:'Synonyms and Antonyms', subtopic:'Synonyms', type:'mcq', difficulty:'Beginner', question:'Choose the synonym of “concise”.', options:['Brief','Verbose','Confused','Distant'], correctAnswer:'Brief', explanation:'Concise means expressing much with few words, so “brief” is the closest synonym.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-grammar-1', category:'Verbal Ability', topic:'Grammar', subtopic:'Subject-verb agreement', type:'mcq', difficulty:'Beginner', question:'Which present-progressive sentence uses singular agreement for the team as one unit?', options:['The team are playing well.','The team is playing well.','The team is play well.','The team are play well.'], correctAnswer:'The team is playing well.', explanation:'With singular agreement, “team” takes “is” followed by “playing”. Plural agreement is also possible when the speakers mean the individual members.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-di-1', category:'Data Interpretation', topic:'Tables', subtopic:'Mean of table values', type:'mcq', difficulty:'Beginner', question:'Sales are 40, 50, and 60 units in January, February, and March. How many units were sold per month on average?', options:['50','45','60','55'], correctAnswer:'50', explanation:'Average = (40 + 50 + 60) / 3 = 150 / 3 = 50.', supportingData:{January:40,February:50,March:60}, source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-sql-1', category:'Technical Aptitude', topic:'SQL and DBMS', subtopic:'Primary key', type:'mcq', difficulty:'Beginner', question:'Which SQL constraint designates one or more columns as the unique, non-null identifier for a row?', options:['Primary key','Foreign key','Index','View'], correctAnswer:'Primary key', explanation:'A primary key is a unique identifier for each row and cannot contain null for the key column.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-oop-1', category:'Technical Aptitude', topic:'OOP', subtopic:'Encapsulation', type:'mcq', difficulty:'Beginner', question:'Which OOP concept restricts direct access to an object’s internal state?', options:['Encapsulation','Inheritance','Polymorphism','Abstraction'], correctAnswer:'Encapsulation', explanation:'Encapsulation combines state and behavior and restricts access through a controlled interface.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'apt-network-1', category:'Technical Aptitude', topic:'Computer Networks', subtopic:'HTTP', type:'mcq', difficulty:'Beginner', question:'Which HTTP status code means “Not Found”?', options:['200','301','404','500'], correctAnswer:'404', explanation:'404 indicates that the requested resource could not be found.', source:'Reviewed catalog', verificationStatus:'verified' }
];

const interview = [
  { id:'int-js-1', category:'Technical Interview', topic:'JavaScript', subtopic:'Core concepts', type:'mcq', difficulty:'Beginner', question:'What does [1, 2].map(n => n * 2) return?', options:['[1, 2]','[2, 4]','[1, 2, 2, 4]','3'], correctAnswer:'[2, 4]', explanation:'The array instance calls Array.prototype.map with a callback. The callback doubles each number, producing a new array containing 2 and 4.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-sql-1', category:'Technical Interview', topic:'SQL', subtopic:'Joins', type:'mcq', difficulty:'Intermediate', question:'Which SQL join returns only pairs of rows that satisfy the join condition, with no unmatched rows?', options:['INNER JOIN','LEFT JOIN','RIGHT JOIN','FULL OUTER JOIN'], correctAnswer:'INNER JOIN', explanation:'An INNER JOIN returns matched rows from both tables and excludes unmatched rows.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-oop-1', category:'Technical Interview', topic:'OOP', subtopic:'Inheritance', type:'descriptive', difficulty:'Intermediate', question:'Explain inheritance and one trade-off compared with composition.', correctAnswer:'Inheritance represents an is-a relationship and reuses implementation, but tight coupling and deep hierarchies can make changes difficult. Composition models a has-a relationship and often provides more flexible behavior.', explanation:'Strong answers mention is-a versus has-a, reuse, coupling, and a practical example.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-dsa-1', category:'Technical Interview', topic:'Data Structures and Algorithms', subtopic:'Complexity', type:'mcq', difficulty:'Beginner', question:'With uniform hashing and bounded load factor, what is the tightest listed average-case lookup bound for a hash table of n entries?', options:['O(1)','O(log n)','O(n)','O(n log n)'], correctAnswer:'O(1)', explanation:'Hash tables provide average constant-time lookup, while worst-case lookup can degrade to O(n).', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-rest-1', category:'Technical Interview', topic:'REST APIs', subtopic:'HTTP methods', type:'mcq', difficulty:'Beginner', question:'Which HTTP method is normally used to create a new resource?', options:['POST','GET','DELETE','HEAD'], correctAnswer:'POST', explanation:'POST is commonly used to create a subordinate or collection resource, although the API contract should remain explicit.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-db-1', category:'Technical Interview', topic:'DBMS', subtopic:'Normalization', type:'descriptive', difficulty:'Intermediate', question:'Describe database normalization and why it is useful.', correctAnswer:'Normalization organizes tables to reduce redundancy and update anomalies. It uses functional dependencies and normal forms while balancing query and performance needs.', explanation:'A strong answer explains redundancy, anomalies, normal forms, and denormalization trade-offs.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-hr-yourself', category:'HR Interview', topic:'Tell me about yourself', subtopic:'Introduction', type:'descriptive', difficulty:'Beginner', question:'How would you introduce your education, strengths, and relevant experience in two minutes?', correctAnswer:'Use a role-focused present-past-future structure: summarize current skills, cite 1-2 verified achievements or projects, and connect future goals to the role.', explanation:'Keep it personal and evidence-based. Do not memorize a single “correct” life story.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-hr-hire', category:'HR Interview', topic:'Why should we hire you?', subtopic:'Value proposition', type:'descriptive', difficulty:'Intermediate', question:'Explain the value you would bring to this role using your own evidence.', correctAnswer:'Connect one or two verified skills or achievements to a current team need, explain how you would contribute, and avoid unsupported claims.', explanation:'The answer should be specific, truthful, relevant, and concise.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-hr-conflict', category:'HR Interview', topic:'Conflict resolution', subtopic:'Team disagreement', type:'descriptive', difficulty:'Intermediate', question:'Describe how you have handled disagreement within a team.', correctAnswer:'Use a situation, action, and result structure: establish the shared goal, listen, clarify facts, propose options, agree on an owner, and describe the outcome.', explanation:'Strong answers emphasize listening, respectful communication, and ownership rather than blaming others.', source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-gd-ai', category:'Group Discussion', topic:'AI and Current Technology Trends', subtopic:'AI in candidate assessments', type:'discussion', difficulty:'Intermediate', question:'Should AI tools be allowed in coding interviews and technical assessments?', correctAnswer:'Discuss benefits, integrity risks, assessment design, and fair-access concerns. Conclude with context-sensitive guidelines.', explanation:'Practice a balanced opening, 2-3 supporting points, 2-3 opposing points, and a conclusion.', discussionGuidance:{ description:'Evaluate whether AI tools should be permitted during candidate assessments and what boundaries create a fair evaluation.', suggestedOpening:'AI assistance is becoming common in real engineering work, so interviews should assess both unaided fundamentals and responsible tool use.', argumentsFor:['Reflects modern engineering workflows.','Can assess how candidates validate and improve generated suggestions.','May improve accessibility when guidelines are consistent.'], argumentsAgainst:['Can obscure a candidate’s independent problem-solving ability.','Unequal access or familiarity can disadvantage candidates.','Generated output may introduce security or correctness risks.'], importantPoints:['State the assessment goal and allowed tools in advance.','Use follow-up questions to verify understanding.','Apply the same rules and access to every candidate.'], conclusionSuggestion:'A balanced policy can permit tools for realistic tasks while separately verifying core reasoning and authorship.'}, source:'Reviewed catalog', verificationStatus:'verified' },
  { id:'int-resume-project', category:'Resume and Project Interview', topic:'Projects', subtopic:'Project walkthrough', type:'descriptive', difficulty:'Intermediate', question:'Walk through one project, including the problem, your technical choices, and the result.', correctAnswer:'Cover context, problem, architecture, your direct contribution, a challenge, a measurable or observable outcome, and what you would improve.', explanation:'Use only verified details from the student profile or resume. Never invent achievements or metrics.', source:'Reviewed catalog', verificationStatus:'verified' }
];

export const PREPARATION_QUESTION_BANK = [
  ...aptitude.map(question => ({ active: true, ...question, module: 'aptitude' })),
  ...interview.map(question => ({ active: true, ...question, module: 'interview' }))
];

// Existing catalog inserts use $setOnInsert. Recognize exact previously shipped lessons
// on bank reads so local edits, inactive rows and historical session snapshots survive.
const previousLessons = {
  "apt-profit-1": {
    "question": "A product costs ₹400 and sells for ₹500. What is the profit percentage?"
  },
  "apt-di-1": {
    "subtopic": "Table totals",
    "question": "Sales are 40, 50, and 60 units in January, February, and March. What is the average monthly sales?"
  },
  "int-gd-ai": {
    "subtopic": "AI in education"
  },
  "apt-grammar-1": {
    "question": "Choose the correct sentence.",
    "explanation": "“Team” is treated as a singular collective noun in this context, so it takes “is playing”."
  },
  "int-js-1": {
    "question": "Which value is returned by Array.map by default?",
    "options": [
      "The original array",
      "A new array",
      "A boolean",
      "A single value"
    ],
    "correctAnswer": "A new array",
    "explanation": "Array.map creates a new array containing the results of applying a callback to every element."
  },
  "int-sql-1": {
    "question": "Which join returns rows when a match exists in both tables?"
  },
  "apt-series-1": {
    "subtopic": "Arithmetic sequence",
    "question": "What comes next: 2, 6, 12, 20, 30, ?"
  },
  "apt-work-1": {
    "question": "A can finish work in 10 days and B in 20 days. Working together, how many days will they take?"
  },
  "apt-odd-1": {
    "question": "Which is the odd one out: Java, Python, JavaScript, HTML?"
  },
  "apt-sql-1": {
    "question": "Which property uniquely identifies each row in a relational table?"
  },
  "int-dsa-1": {
    "question": "What is the average lookup time in a hash table with effective hashing?"
  }
};

const catalogById = new Map(PREPARATION_QUESTION_BANK.map(q => [q.id, q]));
const lessonFields = ['module', 'category', 'topic', 'subtopic', 'type', 'difficulty', 'source',
  'question', 'options', 'correctAnswer', 'explanation', 'supportingData', 'discussionGuidance'];

export function currentBankQuestion(row) {
  const previous = previousLessons[row._id];
  const current = catalogById.get(row._id);
  if (!previous || !current) return row;
  const original = { ...current, ...previous };
  if (!lessonFields.every(key => JSON.stringify(row[key]) === JSON.stringify(original[key]))) return row;
  const changes = Object.fromEntries(Object.keys(previous).map(key => [key, current[key]]));
  return { ...row, ...changes };
}

export function getPreparationQuestions({ module, category, topic, difficulty, limit } = {}) {
  const questions = PREPARATION_QUESTION_BANK.filter(q => q.active && q.verificationStatus === 'verified'
    && (!module || q.module === module) && (!category || q.category === category)
    && (!topic || q.topic === topic) && (!difficulty || q.difficulty === difficulty));
  return limit && questions.length > limit ? [...questions].sort(() => Math.random() - 0.5).slice(0, limit) : questions;
}
