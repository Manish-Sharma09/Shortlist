/**
 * Skill dictionary used for resume ↔ job matching.
 * Format: "Canonical name|alias|alias". Matching is case-insensitive and
 * respects word edges, so "Java" never matches inside "JavaScript".
 * Add skills freely — this list is the main lever for match quality.
 */
const RAW = `
JavaScript|js|es6
TypeScript
React|react.js|reactjs|react js
React Native|react-native
Next.js|nextjs|next js
Angular|angularjs|angular.js
Vue.js|vue|vuejs
Node.js|node|nodejs|node js
Express.js|expressjs|express js
HTML|html5
CSS|css3
Tailwind CSS|tailwind
SASS|scss
Redux
jQuery
Java|core java
Spring Boot|springboot|spring framework|=Spring
Hibernate
Microservices|micro services|microservice
Python
Django
Flask
FastAPI
C++|cpp
C#|c sharp
.NET|dotnet|asp.net|.net core
PHP
Laravel
Golang|go lang
Ruby on Rails|ruby|rails
Kotlin
=Swift|swiftui
Flutter
Dart
Android
iOS
SQL
MySQL
PostgreSQL|postgres
MongoDB|mongo
Oracle
Redis
Elasticsearch|elastic search
Kafka|apache kafka
RabbitMQ
GraphQL
REST API|rest apis|restful|=REST
AWS|amazon web services
Azure|microsoft azure
GCP|google cloud
Docker
Kubernetes|k8s
Terraform
Jenkins
CI/CD|ci cd|cicd
Git|github|gitlab|bitbucket
Linux|unix
Shell scripting|bash|shell script
DevOps
Machine learning|ml
Deep learning
NLP|natural language processing
Computer vision
TensorFlow
PyTorch
scikit-learn|sklearn
Pandas
NumPy
Data analysis|data analytics|data analyst
Data science
Statistics|statistical analysis
Generative AI|genai|gen ai|llm|llms|large language models
Spark|pyspark|apache spark
Hadoop
Airflow
ETL
Data warehousing|data warehouse
Snowflake
Databricks
Power BI|powerbi
Tableau
Looker
=Excel|ms excel|advanced excel|microsoft excel|excel sheets|excel formulas
Google Sheets
VBA|macros
Selenium
Cypress
Playwright
Manual testing
Automation testing|test automation
API testing|postman
JIRA
Agile|scrum
System design
Data structures|dsa|algorithms
OOP|object oriented|oops
MS Office|microsoft office
Figma
Photoshop|adobe photoshop
Illustrator|adobe illustrator
UI/UX|ui ux|ux design|ui design|user experience
Salesforce
SAP FICO|sap fi/co|sap fi co
SAP|sap erp|sap hana
Tally|tally erp|tally prime
GST
TDS
Accounting|accounts payable|accounts receivable|bookkeeping
Financial analysis
Financial modelling|financial modeling
Taxation|income tax|direct tax|indirect tax
Auditing|audit|internal audit
Payroll
Recruitment|talent acquisition|sourcing
HR operations|hr ops|hr generalist
Employee engagement
Digital marketing
SEO|search engine optimization
SEM|google ads|ppc
Social media marketing|smm|social media
Content writing|copywriting|content creation
Email marketing
Google Analytics|ga4
Performance marketing
Affiliate marketing
Lead generation
B2B sales|b2b
B2C sales|b2c
Inside sales
Field sales
Business development|bde
Cold calling
CRM
Negotiation
Customer service|customer support|customer handling
Communication|communication skills|verbal communication|written communication
Team management|team handling|people management|team lead
Stakeholder management
Project management|pmp
Product management|product manager
Operations management
Supply chain|scm
Logistics
Procurement|purchasing
Inventory management
Six Sigma|=Lean
Problem solving
Presentation skills|presentation
`;

export interface SkillPattern {
  canonical: string;
  alias: string;
  re: RegExp;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Word-edge regex that also treats + # . as part of a word (C++, C#, .NET).
 * A leading "=" makes the term case-sensitive, for words that are also plain
 * English ("Excel" the tool vs "excel at", "REST" vs "the rest").
 */
export function skillRegex(term: string): RegExp {
  const caseSensitive = term.startsWith('=');
  const raw = caseSensitive ? term.slice(1) : term;
  const body = escapeRe(raw.trim()).replace(/\s+/g, '[\\s-]*');
  return new RegExp(`(?<![A-Za-z0-9+#])${body}(?![A-Za-z0-9+#])`, caseSensitive ? 'g' : 'gi');
}

const ENTRIES = RAW.trim()
  .split('\n')
  .map((line) => line.split('|').map((s) => s.trim()).filter(Boolean))
  .filter((e): e is [string, ...string[]] => e.length > 0);

const display = (alias: string) => alias.replace(/^=/, '');

/** Longest aliases first so "React Native" wins over "React". */
export const SKILL_PATTERNS: SkillPattern[] = ENTRIES.flatMap(([canonical, ...aliases]) =>
  [canonical, ...aliases].map((alias) => ({
    canonical: display(canonical),
    alias: display(alias),
    re: skillRegex(alias),
  })),
).sort((a, b) => b.alias.length - a.alias.length);

const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const [canonical, ...aliases] of ENTRIES) {
  for (const a of [canonical, ...aliases]) {
    ALIAS_TO_CANONICAL.set(display(a).toLowerCase(), display(canonical));
  }
}

export function canonicalSkill(name: string): string | undefined {
  return ALIAS_TO_CANONICAL.get(name.toLowerCase().trim());
}

/** All dictionary skills mentioned in a piece of text. */
export function findSkills(text: string): string[] {
  let work = ` ${text} `;
  const found = new Set<string>();
  for (const p of SKILL_PATTERNS) {
    p.re.lastIndex = 0;
    if (p.re.test(work)) {
      found.add(p.canonical);
      p.re.lastIndex = 0;
      work = work.replace(p.re, (m) => ' '.repeat(m.length));
    }
  }
  return [...found];
}
