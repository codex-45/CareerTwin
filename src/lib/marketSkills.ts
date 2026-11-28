import { detectRole, ROLES, ROLE_BY_ID } from "./roles";
import { detectSkills, SKILL_BY_NAME, SKILLS, withExtraSkills, type SkillCategory, type SkillDef } from "./skills";

/*
 * Local, deterministic skill extraction, demand calculation, and dynamic catalog
 * management for Jobicy market skills.
 *
 * Security & privacy guarantee:
 * - Job descriptions are treated strictly as untrusted text data.
 * - No job data is ever sent to Gemini, OpenAI, Groq, or any external LLM.
 * - The base 87-skill catalog in `src/lib/skills.ts` is NEVER mutated at runtime.
 */

export interface JobicyOption {
  slug: string;
  label: string;
}

/** Official Jobicy job category (`industry`) slugs from https://jobicy.com/jobs-rss-feed */
export const JOBICY_CATEGORIES: JobicyOption[] = [
  { slug: "", label: "All categories" },
  { slug: "engineering", label: "Software Engineering" },
  { slug: "data-science", label: "Data Science & Analytics" },
  { slug: "admin", label: "DevOps & Infrastructure" },
  { slug: "cybersecurity", label: "Cybersecurity" },
  { slug: "qa-testing", label: "QA & Testing" },
  { slug: "web-app-design", label: "Web & App Design" },
  { slug: "design-multimedia", label: "Creative & Design" },
  { slug: "management", label: "Product & Operations" },
  { slug: "project-management", label: "Project Management" },
  { slug: "technical-support", label: "Technical Support" },
  { slug: "supporting", label: "Customer Success" },
  { slug: "marketing", label: "Marketing & Sales" },
  { slug: "business", label: "Business Development" },
  { slug: "seller", label: "Sales" },
  { slug: "seo", label: "SEO" },
  { slug: "accounting-finance", label: "Finance & Accounting" },
  { slug: "hr", label: "HR & Recruiting" },
  { slug: "copywriting", label: "Editorial & Content" },
  { slug: "education", label: "Education & E-learning" },
  { slug: "healthcare", label: "Healthcare & Medical" },
  { slug: "legal", label: "Legal & Compliance" },
  { slug: "admin-support", label: "Admin & Virtual Assistant" },
];

/** Official Jobicy geographic eligibility (`geo`) slugs from https://jobicy.com/jobs-rss-feed */
export const JOBICY_LOCATIONS: JobicyOption[] = [
  { slug: "", label: "Any location (Worldwide remote)" },
  { slug: "anywhere", label: "Anywhere" },
  { slug: "india", label: "India" },
  { slug: "apac", label: "APAC" },
  { slug: "usa", label: "United States" },
  { slug: "canada", label: "Canada" },
  { slug: "europe", label: "Europe" },
  { slug: "uk", label: "United Kingdom" },
  { slug: "emea", label: "EMEA" },
  { slug: "latam", label: "LATAM" },
  { slug: "singapore", label: "Singapore" },
  { slug: "australia", label: "Australia" },
  { slug: "germany", label: "Germany" },
  { slug: "france", label: "France" },
  { slug: "netherlands", label: "Netherlands" },
  { slug: "ireland", label: "Ireland" },
  { slug: "spain", label: "Spain" },
  { slug: "poland", label: "Poland" },
  { slug: "brazil", label: "Brazil" },
  { slug: "japan", label: "Japan" },
  { slug: "philippines", label: "Philippines" },
  { slug: "vietnam", label: "Vietnam" },
  { slug: "united-arab-emirates", label: "United Arab Emirates" },
];

export const JOBICY_LIMIT_OPTIONS = [20, 50, 100, 150, 200] as const;

export const JOBICY_ATTRIBUTION = {
  name: "Jobicy",
  url: "https://jobicy.com",
  docsUrl: "https://jobicy.com/jobs-rss-feed",
  notice:
    "Job data sourced from Jobicy's public remote jobs API (last 7 days of remote listings). Does not represent the entire Indian or global job market.",
};

export interface JobicyJobRecord {
  id: string;
  title: string;
  description: string;
  company: string;
  location: string;
  jobType: string[];
  categories: string[];
  tags: string[];
  level?: string;
  url?: string;
  pubDate?: string;
  hasDescription: boolean;
}

export interface JobicyFetchFilters {
  industry?: string;
  geo?: string;
  tag?: string;
  limit?: number;
}

export type ApprovalStatus = "Market Demand – Not Yet Verified" | "Approved" | "Rejected";

export interface DynamicMarketSkill {
  id: string;
  name: string;
  cat: SkillCategory;
  aliases: string[];
  jobCount: number;
  demandPercentage: number;
  distinctCompanyCount: number;
  associatedCategories: string[];
  roles: string[];
  source: "Jobicy";
  firstSeen: string;
  lastUpdated: string;
  approvalStatus: ApprovalStatus;
}

export type SkillOrigin = "existing" | "approved-market" | "new";

export interface JobicyDemandRow {
  rank: number;
  id: string;
  name: string;
  cat: SkillCategory;
  origin: SkillOrigin;
  isHighDemand: boolean;
  isEmerging: boolean;
  approvalStatus: "Base Catalog" | ApprovalStatus;
  jobCount: number;
  demandPercentage: number;
  distinctCompanyCount: number;
  companies: string[];
  associatedCategories: { name: string; count: number }[];
  roles: string[];
  confidence: "high" | "low";
  aliases: string[];
}

export interface AnalyzedJobSummary {
  id: string;
  title: string;
  company: string;
  location: string;
  jobType: string[];
  categories: string[];
  url?: string;
  pubDate?: string;
  roleId: string;
  skills: string[];
}

export interface JobicyMarketAnalysis {
  at: string;
  source: "Jobicy";
  isMock: boolean;
  filters: JobicyFetchFilters;
  totalJobsRetrieved: number;
  uniqueJobsAnalyzed: number;
  duplicatesRemoved: number;
  jobsWithoutDescriptions: number;
  jobsWithoutSkills: number;
  totalDistinctSkills: number;
  existingSkillsMatched: number;
  newSkillsDiscovered: number;
  highDemandSkills: string[];
  emergingSkills: string[];
  rows: JobicyDemandRow[];
  suggestions: DynamicMarketSkill[];
  lowConfidenceTerms: { name: string; id: string; jobCount: number }[];
  softSkills: { name: string; jobCount: number; demandPercentage: number }[];
  byCategory: { category: string; jobCount: number; topSkills: { name: string; demandPercentage: number }[] }[];
  byRole: { id: string; title: string; jobCount: number; topSkills: { name: string; demandPercentage: number }[] }[];
  jobs: AnalyzedJobSummary[];
}

/* ------------------------------------------------------------------ */
/* Normalization & Aliasing                                            */
/* ------------------------------------------------------------------ */

export function normalizeSkillTerm(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(?:v?\d+(?:\.\d+)*(?:\.x)?\+?)(?![a-z])/g, " ")
    .replace(/[^a-z0-9+#./ -]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-./ ]+|[-./ ]+$/g, "");
}

/** Spelling-insensitive normalized ID: "Node.js", "node js" and "NodeJS" -> "nodejs". */
export const normalizeSkillId = (raw: string): string => normalizeSkillTerm(raw).replace(/[\s._/-]+/g, "");

const SUFFIX_NOISE = /(framework|frameworks|language|programming|development|developer|library|tool|tools|skills?|concepts?)$/;

function idVariants(raw: string): string[] {
  const k = normalizeSkillId(raw);
  const trimmed = k.replace(SUFFIX_NOISE, "");
  return trimmed && trimmed !== k ? [k, trimmed] : [k];
}

/* ------------------------------------------------------------------ */
/* Extended Technical & Professional Skill Dictionary (Local Only)     */
/* ------------------------------------------------------------------ */

const M = (name: string, cat: SkillCategory, aliases: string[] = [], re?: RegExp): SkillDef => ({
  name,
  cat,
  aliases: [name.toLowerCase(), ...aliases],
  re,
});

export const EXTENDED_MARKET_SKILLS: SkillDef[] = [
  // Languages
  M("Scala", "Languages"),
  M("Ruby", "Languages", ["ruby programming"]),
  M("Perl", "Languages"),
  M("MATLAB", "Languages"),
  M("Groovy", "Languages"),
  M("Solidity", "Languages"),
  M("Elixir", "Languages"),
  // Frontend
  M("jQuery", "Frontend", ["jquery"]),
  M("Bootstrap", "Frontend"),
  M("Svelte", "Frontend", ["sveltekit", "svelte.js"]),
  M("Webpack", "Frontend"),
  M("Vite", "Frontend"),
  M("Material UI", "Frontend", ["mui", "material-ui"]),
  M("Storybook", "Frontend"),
  M("WebAssembly", "Frontend", ["wasm"]),
  // Backend & Architecture
  M("Kafka", "Backend", ["apache kafka", "kafka streams"]),
  M("RabbitMQ", "Backend", ["rabbit mq"]),
  M("gRPC", "Backend", ["grpc"]),
  M("Nginx", "Backend"),
  M("Hibernate", "Backend", ["jpa"]),
  M(".NET", "Backend", [".net core", "asp.net", "dotnet", "dot net"]),
  M("Laravel", "Backend"),
  M("Ruby on Rails", "Backend", ["rails", "ror"]),
  M("NestJS", "Backend", ["nest.js", "nest js"]),
  M("WebSockets", "Backend", ["websocket", "socket.io"]),
  M("Celery", "Backend"),
  M("Prisma", "Backend"),
  M("Event-Driven Architecture", "Backend", ["event driven architecture", "event-driven"]),
  M("API Gateway", "Backend", ["api gateways"]),
  // Databases
  M("Oracle", "Databases", ["oracle db", "pl/sql", "plsql"]),
  M("Cassandra", "Databases", ["apache cassandra"]),
  M("DynamoDB", "Databases", ["dynamo db"]),
  M("Elasticsearch", "Databases", ["elastic search", "opensearch"]),
  M("Snowflake", "Databases"),
  M("BigQuery", "Databases", ["big query"]),
  M("Redshift", "Databases", ["amazon redshift"]),
  M("SQL Server", "Databases", ["mssql", "ms sql", "t-sql", "tsql"]),
  M("Neo4j", "Databases"),
  M("SQLite", "Databases"),
  M("ClickHouse", "Databases"),
  M("Supabase", "Databases"),
  // Cloud & DevOps
  M("Ansible", "Cloud & DevOps"),
  M("Prometheus", "Cloud & DevOps"),
  M("Grafana", "Cloud & DevOps"),
  M("Helm", "Cloud & DevOps", ["helm charts"]),
  M("OpenShift", "Cloud & DevOps"),
  M("Argo CD", "Cloud & DevOps", ["argocd"]),
  M("Datadog", "Cloud & DevOps"),
  M("ELK Stack", "Cloud & DevOps", ["elk", "logstash", "kibana"]),
  M("Splunk", "Cloud & DevOps"),
  M("CloudFormation", "Cloud & DevOps", ["aws cloudformation"]),
  M("Serverless", "Cloud & DevOps", ["serverless architecture"]),
  M("Cloudflare", "Cloud & DevOps", ["cloudflare workers"]),
  M("Pulumi", "Cloud & DevOps"),
  M("Observability", "Cloud & DevOps", ["opentelemetry", "open telemetry"]),
  // AI/ML
  M("Generative AI", "AI/ML", ["genai", "gen ai", "generative ai"]),
  M("LlamaIndex", "AI/ML", ["llama index"]),
  M("AI Agents", "AI/ML", ["agentic ai", "ai agent", "multi-agent", "langgraph"]),
  M("Fine-tuning", "AI/ML", ["fine tuning", "finetuning", "lora", "peft"]),
  M("Reinforcement Learning", "AI/ML"),
  M("Time Series", "AI/ML", ["time-series", "forecasting"]),
  M("SageMaker", "AI/ML", ["aws sagemaker", "amazon sagemaker"]),
  M("Vertex AI", "AI/ML"),
  M("vLLM", "AI/ML"),
  // Data
  M("Databricks", "Data"),
  M("Hadoop", "Data", ["hdfs", "mapreduce"]),
  M("Hive", "Data", ["apache hive"]),
  M("dbt", "Data", ["data build tool"]),
  M("Looker", "Data", ["looker studio"]),
  M("Data Warehousing", "Data", ["data warehouse", "data warehousing"]),
  M("Data Modeling", "Data", ["data modelling", "dimensional modeling"]),
  M("Polars", "Data"),
  M("Apache Flink", "Data", ["flink"]),
  M("Google Analytics", "Data", ["ga4"]),
  M("A/B Testing", "Data", ["ab testing", "a/b tests"]),
  // Testing & QA
  M("Selenium", "CS Fundamentals", ["selenium webdriver"]),
  M("Playwright", "CS Fundamentals"),
  M("Cypress", "CS Fundamentals"),
  M("Appium", "CS Fundamentals"),
  M("TestNG", "CS Fundamentals"),
  M("JMeter", "CS Fundamentals", ["apache jmeter"]),
  M("Cucumber", "CS Fundamentals", ["bdd"]),
  M("Vitest", "CS Fundamentals"),
  // Mobile
  M("iOS", "Mobile", ["ios development"]),
  M("SwiftUI", "Mobile"),
  M("Jetpack Compose", "Mobile"),
  // Tools
  M("Salesforce", "Tools", ["sfdc", "apex"]),
  M("SAP", "Tools", ["sap abap", "sap hana", "abap"]),
  M("ServiceNow", "Tools"),
  M("Confluence", "Tools"),
  M("Bitbucket", "Tools"),
  M("UiPath", "Tools", ["rpa"]),
  M("Sentry", "Tools"),
  // Domain
  M("Cybersecurity", "Domain", ["cyber security", "information security", "infosec"]),
  M("Blockchain", "Domain", ["web3"]),
  M("IoT", "Domain", ["internet of things"]),
  M("Embedded Systems", "Domain", ["embedded c", "firmware", "rtos"]),
  M("Payments", "Domain", ["payment gateway", "fintech"]),
  M("E-commerce", "Domain", ["ecommerce", "e commerce"]),
  M("Healthcare IT", "Domain", ["healthcare", "hl7", "fhir"]),
];

const EXTENDED_BY_NAME = new Map(EXTENDED_MARKET_SKILLS.map((d) => [d.name, d]));

const JOB_SOFT_SKILLS: { name: string; cue: RegExp }[] = [
  { name: "Communication", cue: /\b(communication|articulate|presentation skills|written and verbal)\b/i },
  { name: "Teamwork", cue: /\b(team player|collaborat\w*|cross[- ]functional)\b/i },
  { name: "Problem Solving", cue: /\b(problem[- ]solving|analytical (skills|thinking|mind))\b/i },
  { name: "Leadership", cue: /\b(leadership|lead a team|mentor(ing)? (junior|team|engineers))\b/i },
  { name: "Ownership", cue: /\b(ownership|self[- ]starter|work independently|end[- ]to[- ]end)\b/i },
  { name: "Adaptability", cue: /\b(adaptab\w*|fast[- ]paced|quick learner|willing(ness)? to learn)\b/i },
  { name: "Stakeholder Management", cue: /\b(stakeholder)\b/i },
  { name: "Attention to Detail", cue: /\b(attention to detail|detail[- ]oriented)\b/i },
];

const GENERIC_NON_SKILLS = new Set(
  [
    "communication", "communication skills", "good communication", "written", "verbal", "english",
    "teamwork", "team player", "problem solving", "analytical skills", "leadership",
    "interpersonal skills", "attention to detail", "time management", "self motivated", "fast learner",
    "it", "software", "development", "coding", "programming", "design", "engineering", "technology",
    "technical", "computer science", "b.tech", "btech", "be", "b.e", "me", "m.tech", "mca", "bca",
    "bsc", "msc", "graduate", "any graduate", "post graduate", "degree", "bachelor", "masters",
    "fresher", "freshers", "experience", "years", "yrs", "etc", "others", "other", "good to have",
    "must have", "required", "preferred", "software development", "software engineering",
    "web development", "application development", "it skills", "skills", "tools", "full time",
    "full-time", "part time", "part-time", "contract", "remote", "hybrid", "work from home", "wfh",
    "salary", "location", "sdlc", "coding standards", "best practices", "documentation",
    "debugging", "troubleshooting", "maintenance", "support", "english proficiency",
  ].map(normalizeSkillId),
);

/* ------------------------------------------------------------------ */
/* Base Catalog Index & False-Positive Guards                          */
/* ------------------------------------------------------------------ */

const BASE_SKILL_INDEX = (() => {
  const m = new Map<string, string>();
  for (const s of SKILLS) {
    for (const a of [s.name, ...s.aliases]) {
      if (a.length > 1 || s.name === "C" || s.name === "R") {
        m.set(normalizeSkillId(a), s.name);
      }
    }
  }
  return m;
})();

export const isInBaseCatalog = (term: string): boolean => idVariants(term).some((k) => BASE_SKILL_INDEX.has(k));

export function dynamicSkillsToDefs(catalog: DynamicMarketSkill[]): SkillDef[] {
  return catalog
    .filter((m) => m.approvalStatus === "Approved")
    .map((m) => ({
      name: m.name,
      cat: m.cat,
      aliases: [...new Set([m.name.toLowerCase(), ...m.aliases])].filter((a) => a.length > 1 && !BASE_SKILL_INDEX.has(normalizeSkillId(a))),
    }));
}

function buildCombinedIndex(approved: DynamicMarketSkill[]): Map<string, string> {
  const m = new Map(BASE_SKILL_INDEX);
  for (const s of approved) {
    for (const a of [s.name, ...s.aliases]) {
      const k = normalizeSkillId(a);
      if (k && !m.has(k)) m.set(k, s.name);
    }
  }
  for (const d of EXTENDED_MARKET_SKILLS) {
    for (const a of [d.name, ...d.aliases]) {
      const k = normalizeSkillId(a);
      if (k && !m.has(k)) m.set(k, d.name);
    }
  }
  return m;
}

/**
 * Guards against the English verb "go" (e.g., "go-to-market", "go deep", "ready to go")
 * triggering false positives for the Go programming language in job descriptions.
 */
function hasGenuineGoMention(text: string): boolean {
  if (/\bgolang\b/i.test(text)) return true;
  const cleaned = text.replace(/\bgo[- ]to[- ]market\b/gi, " ");
  return (
    /(?:^|[\s,(/|:])Go(?=\s*(?:[,)/|;]|\b(?:developer|engineer|backend|microservices|programming|language|services|apis?|sdk|code)\b|$))/m.test(
      cleaned,
    ) || /\b(?:in|using|with|written in)\s+Go\b/.test(cleaned)
  );
}

const LIST_CUE =
  /(?:skills?|stack|technolog(?:y|ies)|tools|frameworks|experience (?:with|in|on)|knowledge of|proficien(?:t|cy) (?:in|with)|familiar(?:ity)? with|hands[- ]on (?:experience )?(?:with|in)|exposure to|expertise in|worked on|proficiency in|tech stack)\s*[:–-]?\s*(.+)/i;
const LEAD_NOISE =
  /^(?:(?:strong|good|solid|basic|excellent|deep|working|sound|proven|hands[- ]on|prior|some|any|at least|minimum|knowledge|understanding|experience|exposure|familiarity|proficiency|of|in|with|on|using|the|a|an|and|or|tools like|such as|e\.?g\.?|including|like)\s+)+/i;
const TAIL_NOISE =
  /\s+(?:etc\.?|is a plus|is preferred|preferred|will be a plus|a plus|is mandatory|mandatory|is required|required|is desirable|desirable|and more)$/i;

function extractListCandidates(description: string): string[] {
  const out: string[] = [];
  for (const line of description.split(/\n|(?<=[.!?])\s+/)) {
    const m = line.match(LIST_CUE);
    if (!m) continue;
    for (const piece of m[1].split(/,|;|\s\/\s|\||\band\b|\bor\b|•/)) out.push(piece);
  }
  return out;
}

function cleanCandidate(raw: string): string {
  const trimEnd = (s: string) => s.replace(/[.:;,!\s-]+$/, "");
  return trimEnd(
    trimEnd(raw.replace(/[()[\]{}"'`“”]/g, " ").replace(/\s+/g, " ").trim())
      .replace(LEAD_NOISE, "")
      .replace(TAIL_NOISE, ""),
  ).trim();
}

function plausibleSkillCandidate(term: string, structured: boolean): boolean {
  const words = term.split(" ");
  if (term.length < 2 || term.length > 32 || words.length > 4 || !/[a-z]/i.test(term)) return false;
  if (
    GENERIC_NON_SKILLS.has(normalizeSkillId(term)) ||
    /^\d/.test(term) ||
    /\b(years?|yrs|experience|candidate|ability|role|team|degree|salary|benefit|remote|company|applicant)\b/i.test(term)
  ) {
    return false;
  }
  return structured || /^[A-Z]|[A-Z].*[A-Z]|[.#+]\w|\d/.test(term);
}

function formatDisplayName(surface: string): string {
  return /[A-Z]/.test(surface) ? surface : surface.replace(/\b\w/g, (c) => c.toUpperCase());
}

/* ------------------------------------------------------------------ */
/* Per-Job Extraction & Market Analysis                                */
/* ------------------------------------------------------------------ */

export interface SingleJobExtraction {
  known: Set<string>;
  fresh: Map<string, { surface: string; structured: boolean }>;
  soft: Set<string>;
}

export function extractSkillsFromJobicyJob(
  job: JobicyJobRecord,
  approved: DynamicMarketSkill[] = [],
  index = buildCombinedIndex(approved),
): SingleJobExtraction {
  const approvedDefs = dynamicSkillsToDefs(approved);
  const approvedNames = new Set(approvedDefs.map((d) => d.name));
  const extraDefs = [...approvedDefs, ...EXTENDED_MARKET_SKILLS.filter((d) => !approvedNames.has(d.name))];

  const combinedText = [job.title, job.description, job.tags.join(", ")].filter(Boolean).join("\n");
  const known = new Set(withExtraSkills(extraDefs, () => [...detectSkills(combinedText).keys()]));

  if (known.has("Go") && !hasGenuineGoMention(combinedText) && !job.tags.some((t) => /^(go|golang)$/i.test(t.trim()))) {
    known.delete("Go");
  }

  const fresh: SingleJobExtraction["fresh"] = new Map();
  const consider = (raw: string, structured: boolean) => {
    const term = cleanCandidate(raw);
    if (!term) return;
    if (term.toLowerCase() === "c" || term.toLowerCase() === "r") return;
    const hit = idVariants(term)
      .map((k) => index.get(k))
      .find(Boolean);
    if (hit) {
      if (hit === "Go" && !structured && !hasGenuineGoMention(term)) return;
      known.add(hit);
      return;
    }
    if (!plausibleSkillCandidate(term, structured)) return;
    const id = normalizeSkillId(term);
    if (!id || id.length < 2) return;
    const prev = fresh.get(id);
    if (!prev || (structured && !prev.structured)) fresh.set(id, { surface: term, structured });
  };

  for (const tag of job.tags) consider(tag, true);
  for (const cand of extractListCandidates(job.description)) consider(cand, false);

  const soft = new Set(JOB_SOFT_SKILLS.filter((s) => s.cue.test(combinedText)).map((s) => s.name));
  return { known, fresh, soft };
}

function roundDemandPct(count: number, total: number): number {
  if (!total) return 0;
  return Math.round(((count * 100) / total) * 10) / 10;
}

export function analyzeJobicyMarket(
  inputJobs: JobicyJobRecord[],
  opts: {
    approved?: DynamicMarketSkill[];
    filters?: JobicyFetchFilters;
    duplicatesRemoved?: number;
    totalRetrieved?: number;
    isMock?: boolean;
    now?: string;
  } = {},
): JobicyMarketAnalysis {
  const approved = opts.approved ?? [];
  const filters = opts.filters ?? {};
  const now = opts.now ?? new Date().toISOString();

  // Deduplicate defensively by Jobicy ID
  const seenIds = new Set<string>();
  const jobs: JobicyJobRecord[] = [];
  let localDupes = 0;
  for (const j of inputJobs) {
    if (seenIds.has(j.id)) {
      localDupes++;
      continue;
    }
    seenIds.add(j.id);
    jobs.push(j);
  }

  const totalUnique = jobs.length;
  const duplicatesRemoved = (opts.duplicatesRemoved ?? 0) + localDupes;
  const totalJobsRetrieved = opts.totalRetrieved ?? totalUnique + duplicatesRemoved;
  const index = buildCombinedIndex(approved);
  const approvedIds = new Set(approved.map((a) => a.id));

  type Acc = {
    jobs: number;
    companies: Set<string>;
    categories: Map<string, number>;
    roles: Set<string>;
    surfaces: Map<string, number>;
  };

  const knownAcc = new Map<string, Acc>();
  const freshAcc = new Map<string, Acc>();
  const softCounts = new Map<string, number>();
  const perJob: { job: JobicyJobRecord; roleId: string; skillKeys: Set<string> }[] = [];

  let jobsWithoutDescriptions = 0;
  let jobsWithoutSkills = 0;

  const ensureAcc = (map: Map<string, Acc>, key: string): Acc => {
    let a = map.get(key);
    if (!a) {
      a = { jobs: 0, companies: new Set(), categories: new Map(), roles: new Set(), surfaces: new Map() };
      map.set(key, a);
    }
    return a;
  };

  for (const job of jobs) {
    if (!job.hasDescription || !job.description.trim()) jobsWithoutDescriptions++;
    const roleId = detectRole(`${job.title}\n${job.description}`).id;
    const ex = extractSkillsFromJobicyJob(job, approved, index);
    if (ex.known.size === 0 && ex.fresh.size === 0) jobsWithoutSkills++;

    const companyNorm = job.company.trim();
    const jobCats = job.categories.length ? job.categories : ["Uncategorized"];

    // Count each skill at most once per posting
    for (const name of ex.known) {
      const acc = ensureAcc(knownAcc, name);
      acc.jobs += 1;
      if (companyNorm) acc.companies.add(companyNorm);
      acc.roles.add(roleId);
      for (const c of jobCats) acc.categories.set(c, (acc.categories.get(c) ?? 0) + 1);
    }

    for (const [id, { surface }] of ex.fresh) {
      const acc = ensureAcc(freshAcc, id);
      acc.jobs += 1;
      if (companyNorm) acc.companies.add(companyNorm);
      acc.roles.add(roleId);
      acc.surfaces.set(surface, (acc.surfaces.get(surface) ?? 0) + 1);
      for (const c of jobCats) acc.categories.set(c, (acc.categories.get(c) ?? 0) + 1);
    }

    for (const s of ex.soft) softCounts.set(s, (softCounts.get(s) ?? 0) + 1);

    perJob.push({
      job,
      roleId,
      skillKeys: new Set([...[...ex.known].map(normalizeSkillId), ...ex.fresh.keys()]),
    });
  }

  const rows: JobicyDemandRow[] = [];

  for (const [name, acc] of knownAcc) {
    const id = normalizeSkillId(name);
    const baseDef = SKILL_BY_NAME.get(name);
    const approvedEntry = approved.find((a) => a.id === id || a.name === name);
    const extDef = EXTENDED_BY_NAME.get(name);
    const origin: SkillOrigin = baseDef ? "existing" : approvedEntry || approvedIds.has(id) ? "approved-market" : "new";
    const cat = baseDef?.cat ?? approvedEntry?.cat ?? extDef?.cat ?? "Tools";
    const demandPercentage = roundDemandPct(acc.jobs, totalUnique);
    const associatedCategories = [...acc.categories.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([c, count]) => ({ name: c, count }));
    const aliases = [...new Set([...(baseDef?.aliases ?? approvedEntry?.aliases ?? extDef?.aliases ?? [name.toLowerCase()])])].slice(0, 10);

    rows.push({
      rank: 0,
      id,
      name,
      cat,
      origin,
      isHighDemand: acc.jobs >= 2 && demandPercentage >= 20,
      isEmerging: origin === "new" && acc.jobs >= 2,
      approvalStatus: origin === "existing" ? "Base Catalog" : origin === "approved-market" ? "Approved" : "Market Demand – Not Yet Verified",
      jobCount: acc.jobs,
      demandPercentage,
      distinctCompanyCount: acc.companies.size,
      companies: [...acc.companies].slice(0, 10),
      associatedCategories,
      roles: [...acc.roles],
      confidence: "high",
      aliases,
    });
  }

  for (const [id, acc] of freshAcc) {
    const topSurface = [...acc.surfaces.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const name = formatDisplayName(topSurface);
    const demandPercentage = roundDemandPct(acc.jobs, totalUnique);
    const confidence = acc.jobs >= 2 ? "high" : "low";
    const associatedCategories = [...acc.categories.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([c, count]) => ({ name: c, count }));

    rows.push({
      rank: 0,
      id,
      name,
      cat: "Tools",
      origin: "new",
      isHighDemand: acc.jobs >= 2 && demandPercentage >= 20,
      isEmerging: acc.jobs >= 2,
      approvalStatus: "Market Demand – Not Yet Verified",
      jobCount: acc.jobs,
      demandPercentage,
      distinctCompanyCount: acc.companies.size,
      companies: [...acc.companies].slice(0, 10),
      associatedCategories,
      roles: [...acc.roles],
      confidence,
      aliases: [...new Set([...acc.surfaces.keys()].map(normalizeSkillTerm))].filter((a) => a.length > 1).slice(0, 10),
    });
  }

  rows.sort((a, b) => b.jobCount - a.jobCount || b.distinctCompanyCount - a.distinctCompanyCount || a.name.localeCompare(b.name));
  const highConfRows = rows.filter((r) => r.confidence === "high");
  highConfRows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  const rowById = new Map(highConfRows.map((r) => [r.id, r]));
  const skillNamesForKeys = (keys: Set<string>) =>
    [...keys]
      .map((k) => rowById.get(k))
      .filter((r): r is JobicyDemandRow => !!r)
      .sort((a, b) => b.jobCount - a.jobCount)
      .map((r) => r.name);

  const suggestions: DynamicMarketSkill[] = highConfRows
    .filter((r) => r.origin === "new")
    .map((r) => ({
      id: r.id,
      name: r.name,
      cat: r.cat,
      aliases: r.aliases.filter((a) => !BASE_SKILL_INDEX.has(normalizeSkillId(a))),
      jobCount: r.jobCount,
      demandPercentage: r.demandPercentage,
      distinctCompanyCount: r.distinctCompanyCount,
      associatedCategories: r.associatedCategories.map((c) => c.name),
      roles: r.roles,
      source: "Jobicy",
      firstSeen: now,
      lastUpdated: now,
      approvalStatus: "Market Demand – Not Yet Verified",
    }));

  // Group skills by Jobicy category
  const catMap = new Map<string, typeof perJob>();
  for (const entry of perJob) {
    const cats = entry.job.categories.length ? entry.job.categories : ["Uncategorized"];
    for (const c of cats) catMap.set(c, [...(catMap.get(c) ?? []), entry]);
  }
  const byCategory = [...catMap.entries()]
    .map(([category, list]) => {
      const counts = new Map<string, number>();
      for (const p of list) {
        for (const s of skillNamesForKeys(p.skillKeys)) counts.set(s, (counts.get(s) ?? 0) + 1);
      }
      const topSkills = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 6)
        .map(([name, c]) => ({ name, demandPercentage: roundDemandPct(c, list.length) }));
      return { category, jobCount: list.length, topSkills };
    })
    .sort((a, b) => b.jobCount - a.jobCount);

  // Group skills by CareerTwin role
  const roleMap = new Map<string, typeof perJob>();
  for (const entry of perJob) {
    roleMap.set(entry.roleId, [...(roleMap.get(entry.roleId) ?? []), entry]);
  }
  const byRole = [...roleMap.entries()]
    .map(([id, list]) => {
      const counts = new Map<string, number>();
      for (const p of list) {
        for (const s of skillNamesForKeys(p.skillKeys)) counts.set(s, (counts.get(s) ?? 0) + 1);
      }
      const topSkills = [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 6)
        .map(([name, c]) => ({ name, demandPercentage: roundDemandPct(c, list.length) }));
      return { id, title: ROLE_BY_ID.get(id)?.title ?? id, jobCount: list.length, topSkills };
    })
    .sort((a, b) => b.jobCount - a.jobCount);

  const jobSummaries: AnalyzedJobSummary[] = perJob.slice(0, 100).map(({ job, roleId, skillKeys }) => ({
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    jobType: job.jobType,
    categories: job.categories,
    url: job.url,
    pubDate: job.pubDate,
    roleId,
    skills: skillNamesForKeys(skillKeys).slice(0, 12),
  }));

  return {
    at: now,
    source: "Jobicy",
    isMock: Boolean(opts.isMock),
    filters,
    totalJobsRetrieved,
    uniqueJobsAnalyzed: totalUnique,
    duplicatesRemoved,
    jobsWithoutDescriptions,
    jobsWithoutSkills,
    totalDistinctSkills: highConfRows.length,
    existingSkillsMatched: highConfRows.filter((r) => r.origin === "existing" || r.origin === "approved-market").length,
    newSkillsDiscovered: suggestions.length,
    highDemandSkills: highConfRows.filter((r) => r.isHighDemand).map((r) => r.name),
    emergingSkills: highConfRows.filter((r) => r.isEmerging).map((r) => r.name),
    rows: highConfRows,
    suggestions,
    lowConfidenceTerms: rows
      .filter((r) => r.confidence === "low")
      .map((r) => ({ name: r.name, id: r.id, jobCount: r.jobCount })),
    softSkills: [...softCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, c]) => ({ name, jobCount: c, demandPercentage: roundDemandPct(c, totalUnique) })),
    byCategory,
    byRole,
    jobs: jobSummaries,
  };
}

/* ------------------------------------------------------------------ */
/* Dynamic Catalog Merge & Validation                                  */
/* ------------------------------------------------------------------ */

export const MAX_DYNAMIC_MARKET_SKILLS = 300;
const VALID_CATS: SkillCategory[] = [
  "Languages",
  "Frontend",
  "Backend",
  "Databases",
  "Cloud & DevOps",
  "AI/ML",
  "Data",
  "CS Fundamentals",
  "Mobile",
  "Tools",
  "Domain",
];

/**
 * Merges incoming dynamic market skills into the active catalog without ever
 * duplicating or overwriting any of the 87 base skills in `src/lib/skills.ts`.
 */
export function mergeDynamicCatalog(
  existing: DynamicMarketSkill[],
  incoming: DynamicMarketSkill[],
  now = new Date().toISOString(),
): DynamicMarketSkill[] {
  const out = new Map<string, DynamicMarketSkill>();
  for (const item of existing) out.set(item.id, item);

  for (const s of incoming) {
    const id = normalizeSkillId(s.id || s.name);
    if (!id || SKILL_BY_NAME.has(s.name) || isInBaseCatalog(s.name) || BASE_SKILL_INDEX.has(id)) continue;

    const match =
      out.get(id) ??
      [...out.values()].find(
        (o) =>
          o.name.toLowerCase() === s.name.toLowerCase() ||
          o.aliases.some((a) => normalizeSkillId(a) === id) ||
          s.aliases.some((a) => normalizeSkillId(a) === o.id),
      );

    if (match) {
      out.set(match.id, {
        ...match,
        aliases: [...new Set([...match.aliases, ...s.aliases])].slice(0, 12),
        jobCount: s.jobCount,
        demandPercentage: s.demandPercentage,
        distinctCompanyCount: s.distinctCompanyCount,
        associatedCategories: [...new Set([...match.associatedCategories, ...s.associatedCategories])].slice(0, 10),
        roles: [...new Set([...match.roles, ...s.roles])],
        lastUpdated: s.lastUpdated || now,
        approvalStatus: s.approvalStatus || match.approvalStatus,
      });
    } else if (out.size < MAX_DYNAMIC_MARKET_SKILLS) {
      out.set(id, {
        ...s,
        id,
        firstSeen: s.firstSeen || now,
        lastUpdated: s.lastUpdated || now,
      });
    }
  }

  return [...out.values()];
}

const cleanStr = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const cleanNum = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100000, v)) : 0);

export function sanitizeDynamicCatalog(raw: unknown): { catalog: DynamicMarketSkill[]; dropped: number } {
  if (!Array.isArray(raw)) return { catalog: [], dropped: raw === undefined ? 0 : 1 };
  const valid: DynamicMarketSkill[] = [];
  for (const item of raw.slice(0, MAX_DYNAMIC_MARKET_SKILLS * 2)) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const name = cleanStr(o.name, 40).trim();
    if (name.length < 2 || !/[a-z]/i.test(name) || /[\u0000-\u001f<>{}"`\\]/.test(name)) continue;
    const cat = VALID_CATS.includes(o.cat as SkillCategory) ? (o.cat as SkillCategory) : "Tools";
    const aliases = Array.isArray(o.aliases)
      ? o.aliases
          .map((a) => normalizeSkillTerm(cleanStr(a, 40)))
          .filter((a) => a.length > 1)
          .slice(0, 12)
      : [];
    const roles = Array.isArray(o.roles) ? o.roles.filter((r): r is string => typeof r === "string" && ROLE_BY_ID.has(r)) : [];
    const associatedCategories = Array.isArray(o.associatedCategories)
      ? o.associatedCategories.filter((c): c is string => typeof c === "string" && c.trim().length > 0).slice(0, 10)
      : [];
    const approvalStatus: ApprovalStatus =
      o.approvalStatus === "Approved" || o.approvalStatus === "Rejected" || o.approvalStatus === "Market Demand – Not Yet Verified"
        ? o.approvalStatus
        : "Market Demand – Not Yet Verified";

    valid.push({
      id: normalizeSkillId(name),
      name,
      cat,
      aliases,
      jobCount: cleanNum(o.jobCount),
      demandPercentage: Math.min(100, cleanNum(o.demandPercentage)),
      distinctCompanyCount: cleanNum(o.distinctCompanyCount),
      associatedCategories,
      roles,
      source: "Jobicy",
      firstSeen: cleanStr(o.firstSeen, 40),
      lastUpdated: cleanStr(o.lastUpdated, 40),
      approvalStatus,
    });
  }
  const catalog = mergeDynamicCatalog([], valid);
  return { catalog, dropped: raw.length - catalog.length };
}

export interface JobicyCachedResult {
  queryKey: string;
  fetchedAt: string;
  jobs: JobicyJobRecord[];
  stats: {
    received: number;
    invalid: number;
    duplicates: number;
    missingDescription: number;
    pagesFetched: number;
  };
}

export interface JobicyMarketState {
  active: DynamicMarketSkill[];
  pending: DynamicMarketSkill[];
  rejectedIds: string[];
  analysis?: JobicyMarketAnalysis;
  cache?: JobicyCachedResult;
  updatedAt?: string;
  loadError?: string;
}

export const EMPTY_JOBICY_STATE: JobicyMarketState = {
  active: [],
  pending: [],
  rejectedIds: [],
};

export function sanitizeJobicyState(raw: unknown): JobicyMarketState {
  if (raw === undefined || raw === null) return EMPTY_JOBICY_STATE;
  if (typeof raw !== "object") {
    return {
      ...EMPTY_JOBICY_STATE,
      loadError: "Saved Jobicy market skills were unreadable and were reset. The base 87-skill catalog is intact.",
    };
  }
  const o = raw as Record<string, unknown>;
  const active = sanitizeDynamicCatalog(o.active);
  const pending = sanitizeDynamicCatalog(o.pending);
  const rejectedIds = Array.isArray(o.rejectedIds)
    ? o.rejectedIds.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, MAX_DYNAMIC_MARKET_SKILLS)
    : [];

  const a = o.analysis as JobicyMarketAnalysis | undefined;
  const analysis =
    a && typeof a === "object" && Array.isArray(a.rows) && typeof a.uniqueJobsAnalyzed === "number" && Array.isArray(a.suggestions)
      ? a
      : undefined;

  const c = o.cache as JobicyCachedResult | undefined;
  const cache =
    c && typeof c === "object" && typeof c.queryKey === "string" && typeof c.fetchedAt === "string" && Array.isArray(c.jobs)
      ? c
      : undefined;

  const dropped = active.dropped + pending.dropped + (o.analysis && !analysis ? 1 : 0);
  return {
    active: active.catalog,
    pending: pending.catalog.filter((p) => !active.catalog.some((act) => act.id === p.id) && !rejectedIds.includes(p.id)),
    rejectedIds,
    analysis,
    cache,
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : undefined,
    loadError: dropped ? `Ignored ${dropped} malformed saved market entr${dropped === 1 ? "y" : "ies"}. Base catalog is intact.` : undefined,
  };
}

export const jobicyQueryKey = (f: JobicyFetchFilters) =>
  `${(f.industry ?? "").trim().toLowerCase()}|${(f.geo ?? "").trim().toLowerCase()}|${(f.tag ?? "").trim().toLowerCase()}|${f.limit ?? 50}`;

export const JOBICY_CACHE_TTL_MS = 10 * 60 * 1000;

export function isJobicyCacheFresh(cache: JobicyCachedResult | undefined, filters: JobicyFetchFilters, nowMs = Date.now()): boolean {
  if (!cache) return false;
  if (cache.queryKey !== jobicyQueryKey(filters)) return false;
  const ts = Date.parse(cache.fetchedAt);
  return Number.isFinite(ts) && nowMs - ts < JOBICY_CACHE_TTL_MS;
}

export const ROLE_ID_LIST = ROLES.map((r) => r.id);

/* ------------------------------------------------------------------ */
/* Development / Offline Mock Fixtures (Clearly Tagged as Mock Data)   */
/* ------------------------------------------------------------------ */

export const JOBICY_MOCK_FIXTURES: JobicyJobRecord[] = [
  {
    id: "mock-jobicy-1",
    title: "Senior Full-Stack Engineer (TypeScript & Next.js)",
    description:
      "Build scalable SaaS web apps with TypeScript, React, Next.js, Node.js, and PostgreSQL. Deploy containerized services via Docker on AWS. Experience with Playwright end-to-end testing and GraphQL APIs is a plus. Strong communication and ownership.",
    company: "CloudScale Remote (Mock Fixture)",
    location: "Anywhere",
    jobType: ["Full-Time"],
    categories: ["Software Engineering"],
    tags: ["TypeScript", "Next.js", "PostgreSQL", "Playwright"],
    url: "https://jobicy.com",
    pubDate: "2026-11-27T10:00:00+00:00",
    hasDescription: true,
  },
  {
    id: "mock-jobicy-2",
    title: "Backend Distributed Systems Engineer",
    description:
      "Design high-throughput microservices in Go and Python. Skills: Kafka, PostgreSQL, Redis, Kubernetes, Terraform, and Prometheus observability. Collaborate with cross-functional remote teams.",
    company: "StreamFlow Labs (Mock Fixture)",
    location: "Europe, UK",
    jobType: ["Full-Time"],
    categories: ["Software Engineering"],
    tags: ["Golang", "Kafka", "Kubernetes", "Prometheus"],
    url: "https://jobicy.com",
    pubDate: "2026-11-27T09:00:00+00:00",
    hasDescription: true,
  },
  {
    id: "mock-jobicy-3",
    title: "AI Platform Engineer",
    description:
      "Productionize Generative AI workflows, RAG pipelines, and AI Agents using Python, FastAPI, LLMs, Vector Databases, and Docker. Familiarity with Kafka event streams and Grafana monitoring.",
    company: "VectorMind AI (Mock Fixture)",
    location: "USA, Canada",
    jobType: ["Full-Time"],
    categories: ["Data Science & Analytics", "Software Engineering"],
    tags: ["Python", "Generative AI", "RAG", "Kafka"],
    url: "https://jobicy.com",
    pubDate: "2026-11-26T18:00:00+00:00",
    hasDescription: true,
  },
  {
    id: "mock-jobicy-4",
    title: "Data Analytics Engineer",
    description:
      "Model analytical warehouse tables using SQL, dbt, Snowflake, and Python. Build executive dashboards in Looker and run A/B testing experiments. Strong analytical skills.",
    company: "MetricPulse (Mock Fixture)",
    location: "APAC",
    jobType: ["Full-Time"],
    categories: ["Data Science & Analytics"],
    tags: ["SQL", "dbt", "Snowflake", "Looker"],
    url: "https://jobicy.com",
    pubDate: "2026-11-26T15:00:00+00:00",
    hasDescription: true,
  },
  {
    id: "mock-jobicy-5",
    title: "Platform / Site Reliability Engineer",
    description:
      "Automate cloud infrastructure on AWS using Terraform, Kubernetes, Helm, Docker, and GitHub Actions CI/CD. Build dashboards with Prometheus and Grafana. End-to-end Playwright smoke checks.",
    company: "InfraGrid (Mock Fixture)",
    location: "Anywhere",
    jobType: ["Full-Time"],
    categories: ["DevOps & Infrastructure"],
    tags: ["AWS", "Terraform", "Prometheus", "Grafana", "Playwright"],
    url: "https://jobicy.com",
    pubDate: "2026-11-26T12:00:00+00:00",
    hasDescription: true,
  },
];
