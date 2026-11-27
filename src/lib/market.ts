import { dedupeJobs, jobRoleId, type JobFilters, type JobPosting, type JobSource } from "./jobs";
import { ROLES, ROLE_BY_ID } from "./roles";
import { SKILLS, SKILL_BY_NAME, detectSkills, withExtraSkills, type SkillCategory, type SkillDef } from "./skills";

/* Everything in this module is deterministic, local TypeScript. Job text is treated as
   data only — it is matched against patterns, never interpreted or sent to an LLM. */

export interface MarketSkill {
  name: string;
  key: string;
  cat: SkillCategory;
  aliases: string[];
  source: JobSource;
  firstSeen: string;
  lastUpdated: string;
  /** Postings (in the latest analysis) that asked for this skill. */
  jobs: number;
  share: number;
  roles: string[];
}

export type RowKind = "base" | "market" | "new";

export interface MarketRow {
  name: string;
  key: string;
  kind: RowKind;
  cat: SkillCategory;
  jobs: number;
  share: number;
  trending: boolean;
  roles: string[];
  /** "low" = a free-text term seen in a single posting; shown but not suggested. */
  confidence: "high" | "low";
}

export interface MarketJobSummary {
  id: string;
  title: string;
  company: string;
  location: string;
  experience: string;
  url?: string;
  roleId: string;
  skills: string[];
}

export interface MarketReport {
  at: string;
  source: JobSource;
  demo: boolean;
  filters: JobFilters;
  jobsAnalyzed: number;
  duplicatesRemoved: number;
  jobsWithoutSkills: number;
  existingMatched: number;
  newDiscovered: number;
  rows: MarketRow[];
  suggestions: MarketSkill[];
  trending: string[];
  highDemand: string[];
  lowDemand: { name: string; share: number }[];
  soft: { name: string; jobs: number; share: number }[];
  byRole: { id: string; title: string; jobs: number; top: { name: string; share: number }[] }[];
  jobs: MarketJobSummary[];
}

/* ------------------------------------------------------------------ */
/* Normalisation                                                       */
/* ------------------------------------------------------------------ */

export function normalizeTerm(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(?:v?\d+(?:\.\d+)*(?:\.x)?\+?)(?![a-z])/g, " ")
    .replace(/[^a-z0-9+#./ -]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-./ ]+|[-./ ]+$/g, "");
}

/** Spelling-insensitive identity: "Node.js", "node js" and "NodeJS" share one key. */
export const termKey = (s: string) => normalizeTerm(s).replace(/[\s._/-]+/g, "");

const SUFFIX = /(framework|frameworks|language|programming|development|developer|library|tool|tools|skills?|concepts?)$/;

function keyVariants(s: string): string[] {
  const k = termKey(s);
  const trimmed = k.replace(SUFFIX, "");
  return trimmed && trimmed !== k ? [k, trimmed] : [k];
}

/* ------------------------------------------------------------------ */
/* Vocabulary of real market skills that are not in the base catalog   */
/* ------------------------------------------------------------------ */

const V = (name: string, cat: SkillCategory, aliases: string[] = []): SkillDef => ({ name, cat, aliases: [name.toLowerCase(), ...aliases] });

export const MARKET_VOCAB: SkillDef[] = [
  V("Scala", "Languages"),
  V("Ruby", "Languages"),
  V("Perl", "Languages"),
  V("MATLAB", "Languages"),
  V("Groovy", "Languages"),
  V("Solidity", "Languages"),
  V("jQuery", "Frontend", ["jquery"]),
  V("Bootstrap", "Frontend"),
  V("Svelte", "Frontend", ["sveltekit"]),
  V("Webpack", "Frontend"),
  V("Material UI", "Frontend", ["mui", "material-ui"]),
  V("Kafka", "Backend", ["apache kafka", "kafka streams"]),
  V("RabbitMQ", "Backend", ["rabbit mq"]),
  V("gRPC", "Backend", ["grpc"]),
  V("Nginx", "Backend"),
  V("Hibernate", "Backend", ["jpa"]),
  V(".NET", "Backend", [".net core", "asp.net", "dotnet", "dot net"]),
  V("Laravel", "Backend"),
  V("Ruby on Rails", "Backend", ["rails", "ror"]),
  V("NestJS", "Backend", ["nest.js", "nest js"]),
  V("WebSockets", "Backend", ["websocket", "socket.io"]),
  V("Oracle", "Databases", ["oracle db", "pl/sql", "plsql"]),
  V("Cassandra", "Databases", ["apache cassandra"]),
  V("DynamoDB", "Databases", ["dynamo db"]),
  V("Elasticsearch", "Databases", ["elastic search", "opensearch"]),
  V("Snowflake", "Databases"),
  V("BigQuery", "Databases", ["big query"]),
  V("Redshift", "Databases", ["amazon redshift"]),
  V("SQL Server", "Databases", ["mssql", "ms sql", "t-sql", "tsql"]),
  V("Neo4j", "Databases"),
  V("SQLite", "Databases"),
  V("Ansible", "Cloud & DevOps"),
  V("Prometheus", "Cloud & DevOps"),
  V("Grafana", "Cloud & DevOps"),
  V("Helm", "Cloud & DevOps", ["helm charts"]),
  V("OpenShift", "Cloud & DevOps"),
  V("Argo CD", "Cloud & DevOps", ["argocd"]),
  V("Datadog", "Cloud & DevOps"),
  V("ELK Stack", "Cloud & DevOps", ["elk", "logstash", "kibana"]),
  V("Splunk", "Cloud & DevOps"),
  V("CloudFormation", "Cloud & DevOps", ["aws cloudformation"]),
  V("Serverless", "Cloud & DevOps", ["serverless architecture"]),
  V("Generative AI", "AI/ML", ["genai", "gen ai", "generative ai"]),
  V("LlamaIndex", "AI/ML", ["llama index"]),
  V("AI Agents", "AI/ML", ["agentic ai", "ai agent", "multi-agent"]),
  V("Fine-tuning", "AI/ML", ["fine tuning", "finetuning", "lora", "peft"]),
  V("Reinforcement Learning", "AI/ML"),
  V("Time Series", "AI/ML", ["time-series", "forecasting"]),
  V("SageMaker", "AI/ML", ["aws sagemaker", "amazon sagemaker"]),
  V("Vertex AI", "AI/ML"),
  V("Databricks", "Data"),
  V("Hadoop", "Data", ["hdfs", "mapreduce"]),
  V("Hive", "Data", ["apache hive"]),
  V("dbt", "Data", ["data build tool"]),
  V("Looker", "Data", ["looker studio"]),
  V("Data Warehousing", "Data", ["data warehouse", "data warehousing"]),
  V("Data Modeling", "Data", ["data modelling", "dimensional modeling"]),
  V("Alteryx", "Data"),
  V("SAS", "Data"),
  V("Informatica", "Data"),
  V("Google Analytics", "Data", ["ga4"]),
  V("A/B Testing", "Data", ["ab testing", "a/b tests"]),
  V("Selenium", "CS Fundamentals", ["selenium webdriver"]),
  V("Playwright", "CS Fundamentals"),
  V("Cypress", "CS Fundamentals"),
  V("Appium", "CS Fundamentals"),
  V("TestNG", "CS Fundamentals"),
  V("JMeter", "CS Fundamentals", ["apache jmeter"]),
  V("Cucumber", "CS Fundamentals", ["bdd"]),
  V("iOS", "Mobile", ["ios development"]),
  V("SwiftUI", "Mobile"),
  V("Jetpack Compose", "Mobile"),
  V("Salesforce", "Tools", ["sfdc", "apex"]),
  V("SAP", "Tools", ["sap abap", "sap hana", "abap"]),
  V("ServiceNow", "Tools"),
  V("Confluence", "Tools"),
  V("Bitbucket", "Tools"),
  V("UiPath", "Tools", ["rpa"]),
  V("Power Automate", "Tools"),
  V("Cybersecurity", "Domain", ["cyber security", "information security", "infosec"]),
  V("Blockchain", "Domain", ["web3"]),
  V("IoT", "Domain", ["internet of things"]),
  V("Embedded Systems", "Domain", ["embedded c", "firmware", "rtos"]),
  V("Payments", "Domain", ["payment gateway", "upi"]),
  V("BFSI", "Domain", ["banking", "capital markets"]),
  V("E-commerce", "Domain", ["ecommerce", "e commerce"]),
  V("Healthcare IT", "Domain", ["healthcare", "hl7", "fhir"]),
];

const VOCAB_BY_NAME = new Map(MARKET_VOCAB.map((d) => [d.name, d]));

const JD_SOFT: { name: string; cue: RegExp }[] = [
  { name: "Communication", cue: /communication|articulate|presentation skills/i },
  { name: "Teamwork", cue: /team player|collaborat|cross[- ]functional/i },
  { name: "Problem Solving", cue: /problem[- ]solving|analytical (skills|thinking|mind)/i },
  { name: "Leadership", cue: /leadership|lead a team|mentor(ing)? (junior|team)/i },
  { name: "Ownership", cue: /ownership|self[- ]starter|work independently|accountab/i },
  { name: "Adaptability", cue: /adaptab|fast[- ]paced|quick learner|willing(ness)? to learn/i },
  { name: "Stakeholder Management", cue: /stakeholder/i },
  { name: "Attention to Detail", cue: /attention to detail|detail[- ]oriented/i },
];

/** Phrases that look like skills in a list but are not technical skills. */
const GENERIC = new Set(
  [
    "communication", "communication skills", "good communication", "written", "verbal", "english", "teamwork", "team player", "problem solving",
    "analytical skills", "leadership", "interpersonal skills", "attention to detail", "time management", "self motivated", "fast learner",
    "it", "software", "development", "coding", "programming", "design", "engineering", "technology", "technical", "computer science",
    "b.tech", "btech", "be", "b.e", "me", "m.tech", "mca", "bca", "bsc", "msc", "graduate", "any graduate", "post graduate", "degree", "bachelor",
    "fresher", "freshers", "experience", "years", "yrs", "etc", "others", "other", "good to have", "must have", "required", "preferred",
    "software development", "software engineering", "web development", "application development", "it skills", "skills", "tools",
    "full time", "part time", "remote", "hybrid", "work from home", "wfh", "immediate joiner", "salary", "ctc", "lpa", "location",
    "sdlc", "coding standards", "best practices", "documentation", "debugging", "troubleshooting", "maintenance", "support",
  ].map(termKey),
);

/* ------------------------------------------------------------------ */
/* Catalog index                                                       */
/* ------------------------------------------------------------------ */

const BASE_INDEX = (() => {
  const m = new Map<string, string>();
  for (const s of SKILLS) for (const a of [s.name, ...s.aliases]) if (a.length > 1) m.set(termKey(a), s.name);
  return m;
})();

/** True if a term (any spelling) already exists in the static 87-skill catalog. */
export const inBaseCatalog = (term: string) => keyVariants(term).some((k) => BASE_INDEX.has(k));

export function toSkillDefs(catalog: MarketSkill[]): SkillDef[] {
  return catalog.map((m) => ({ name: m.name, cat: m.cat, aliases: [...new Set([m.name.toLowerCase(), ...m.aliases])].filter((a) => a.length > 1 && !BASE_INDEX.has(termKey(a))) }));
}

function buildIndex(active: MarketSkill[]): Map<string, string> {
  const m = new Map(BASE_INDEX);
  for (const s of active) for (const a of [s.name, ...s.aliases]) if (!m.has(termKey(a))) m.set(termKey(a), s.name);
  for (const d of MARKET_VOCAB) for (const a of [d.name, ...d.aliases]) if (!m.has(termKey(a))) m.set(termKey(a), d.name);
  return m;
}

/* ------------------------------------------------------------------ */
/* Extraction                                                          */
/* ------------------------------------------------------------------ */

const LIST_CUE = /(?:skills?|stack|technolog(?:y|ies)|tools|frameworks|experience (?:with|in|on)|knowledge of|proficien(?:t|cy) (?:in|with)|familiar(?:ity)? with|hands[- ]on (?:experience )?(?:with|in)|exposure to|expertise in|worked on)\s*[:–-]?\s*(.+)/i;
const LEAD_NOISE = /^(?:(?:strong|good|solid|basic|excellent|deep|working|sound|proven|hands[- ]on|prior|some|any|at least|minimum|knowledge|understanding|experience|exposure|familiarity|proficiency|of|in|with|on|using|the|a|an|and|or|tools like|such as|e\.?g\.?|including|like)\s+)+/i;
const TAIL_NOISE = /\s+(?:etc\.?|is a plus|is preferred|preferred|will be a plus|a plus|is mandatory|mandatory|is required|required|is desirable|desirable)$/i;

function listCandidates(description: string): string[] {
  const out: string[] = [];
  for (const line of description.split(/\n|(?<=[.!?])\s+/)) {
    const m = line.match(LIST_CUE);
    if (!m) continue;
    // A bare "/" is part of names like A/B, CI/CD and PL/SQL; only a spaced " / " separates items.
    for (const piece of m[1].split(/,|;|\s\/\s|\||\band\b|\bor\b|•/)) out.push(piece);
  }
  return out;
}

function cleanCandidate(raw: string): string {
  const trimEnd = (s: string) => s.replace(/[.:;,!\s-]+$/, "");
  return trimEnd(trimEnd(raw.replace(/[()[\]{}"'`“”]/g, " ").replace(/\s+/g, " ").trim()).replace(LEAD_NOISE, "").replace(TAIL_NOISE, "")).trim();
}

/** Looks like a technology name rather than prose: short, and not a generic phrase. */
function plausibleSkill(term: string, structured: boolean): boolean {
  const words = term.split(" ");
  if (term.length < 2 || term.length > 32 || words.length > 4 || !/[a-z]/i.test(term)) return false;
  if (GENERIC.has(termKey(term)) || /^\d/.test(term) || /\b(years?|yrs|experience|candidate|ability|role|team|degree)\b/i.test(term)) return false;
  // Free-text terms must look like a proper noun or a technical token, e.g. "Kafka", "Node.js", "gRPC".
  return structured || /^[A-Z]|[A-Z].*[A-Z]|[.#+]\w|\d/.test(term);
}

function displayName(surface: string): string {
  return /[A-Z]/.test(surface) ? surface : surface.replace(/\b\w/g, (c) => c.toUpperCase());
}

interface JobExtraction {
  known: Set<string>;
  fresh: Map<string, { surface: string; structured: boolean }>;
  soft: Set<string>;
}

export function extractJobSkills(job: JobPosting, active: MarketSkill[] = [], index = buildIndex(active)): JobExtraction {
  const activeDefs = toSkillDefs(active);
  const activeNames = new Set(activeDefs.map((d) => d.name));
  const scanDefs = [...activeDefs, ...MARKET_VOCAB.filter((d) => !activeNames.has(d.name))];
  const text = [job.title, job.description, job.keySkills.join(", "), job.preferredSkills.join(", ")].join("\n");
  const known = new Set(withExtraSkills(scanDefs, () => [...detectSkills(text).keys()]));
  const fresh: JobExtraction["fresh"] = new Map();

  const consider = (raw: string, structured: boolean) => {
    const term = cleanCandidate(raw);
    if (!term) return;
    const hit = keyVariants(term).map((k) => index.get(k)).find(Boolean);
    if (hit) {
      known.add(hit);
      return;
    }
    if (!plausibleSkill(term, structured)) return;
    const key = termKey(term);
    const prev = fresh.get(key);
    if (!prev || (structured && !prev.structured)) fresh.set(key, { surface: term, structured });
  };
  for (const t of [...job.keySkills, ...job.preferredSkills]) consider(t, true);
  for (const t of listCandidates(job.description)) consider(t, false);

  const soft = new Set(JD_SOFT.filter((s) => s.cue.test(text)).map((s) => s.name));
  return { known, fresh, soft };
}

/* ------------------------------------------------------------------ */
/* Aggregation                                                         */
/* ------------------------------------------------------------------ */

const pct = (n: number, d: number) => (d ? Math.round((100 * n) / d) : 0);

export function analyzeMarket(
  input: JobPosting[],
  opts: { active?: MarketSkill[]; filters?: JobFilters; source?: JobSource; now?: string } = {},
): MarketReport {
  const active = opts.active ?? [];
  const filters = opts.filters ?? {};
  const now = opts.now ?? new Date().toISOString();
  const { jobs, duplicates } = dedupeJobs(input);
  const n = jobs.length;
  const index = buildIndex(active);
  const activeNames = new Set(active.map((a) => a.name));

  const known = new Map<string, { jobs: number; roles: Set<string> }>();
  const fresh = new Map<string, { jobs: number; roles: Set<string>; surfaces: Map<string, number>; structured: boolean }>();
  const soft = new Map<string, number>();
  const perJob: { job: JobPosting; roleId: string; roles: Set<string>; keys: Set<string> }[] = [];
  let jobsWithoutSkills = 0;

  for (const job of jobs) {
    const roleId = jobRoleId(job);
    const roles = new Set([roleId, ...(filters.role && ROLE_BY_ID.has(filters.role) ? [filters.role] : [])]);
    const ex = extractJobSkills(job, active, index);
    if (!ex.known.size && !ex.fresh.size) jobsWithoutSkills++;
    for (const name of ex.known) {
      const k = known.get(name) ?? { jobs: 0, roles: new Set<string>() };
      k.jobs++;
      roles.forEach((r) => k.roles.add(r));
      known.set(name, k);
    }
    for (const [key, { surface, structured }] of ex.fresh) {
      const f = fresh.get(key) ?? { jobs: 0, roles: new Set<string>(), surfaces: new Map<string, number>(), structured: false };
      f.jobs++;
      f.structured ||= structured;
      f.surfaces.set(surface, (f.surfaces.get(surface) ?? 0) + 1);
      roles.forEach((r) => f.roles.add(r));
      fresh.set(key, f);
    }
    for (const s of ex.soft) soft.set(s, (soft.get(s) ?? 0) + 1);
    perJob.push({ job, roleId, roles, keys: new Set([...[...ex.known].map(termKey), ...ex.fresh.keys()]) });
  }

  const trendingMin = Math.max(2, Math.ceil(n * 0.25));
  const rows: MarketRow[] = [];
  for (const [name, k] of known) {
    const base = SKILL_BY_NAME.get(name);
    const kind: RowKind = base ? "base" : activeNames.has(name) ? "market" : "new";
    const cat = base?.cat ?? active.find((a) => a.name === name)?.cat ?? VOCAB_BY_NAME.get(name)?.cat ?? "Tools";
    rows.push({ name, key: termKey(name), kind, cat, jobs: k.jobs, share: pct(k.jobs, n), trending: k.jobs >= trendingMin, roles: [...k.roles], confidence: "high" });
  }
  for (const [key, f] of fresh) {
    const surface = [...f.surfaces.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const confidence = f.jobs >= 2 ? "high" : "low";
    rows.push({ name: displayName(surface), key, kind: "new", cat: "Tools", jobs: f.jobs, share: pct(f.jobs, n), trending: f.jobs >= trendingMin, roles: [...f.roles], confidence });
  }
  rows.sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name));
  const rowByKey = new Map(rows.filter((r) => r.confidence === "high").map((r) => [r.key, r]));
  const namesOf = (keys: Set<string>) => [...keys].map((k) => rowByKey.get(k)).filter((r): r is MarketRow => !!r).sort((a, b) => b.jobs - a.jobs).map((r) => r.name);
  const summaries: MarketJobSummary[] = perJob.slice(0, 100).map(({ job, roleId, keys }) => ({
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    experience: job.experience,
    url: job.url,
    roleId,
    skills: namesOf(keys).slice(0, 12),
  }));

  const aliasesFor = (row: MarketRow) => {
    const vocab = VOCAB_BY_NAME.get(row.name);
    const surfaces = fresh.get(row.key)?.surfaces.keys() ?? [];
    return [...new Set([...(vocab?.aliases ?? []), ...[...surfaces].map(normalizeTerm)])].filter((a) => a.length > 1 && !BASE_INDEX.has(termKey(a))).slice(0, 10);
  };
  const suggestions: MarketSkill[] = rows
    .filter((r) => r.kind === "new" && r.confidence === "high")
    .map((r) => ({ name: r.name, key: r.key, cat: r.cat, aliases: aliasesFor(r), source: opts.source ?? "naukri-import", firstSeen: now, lastUpdated: now, jobs: r.jobs, share: r.share, roles: r.roles }));

  const target = filters.role ? ROLE_BY_ID.get(filters.role) : undefined;
  const lowDemand = target
    ? Object.keys(target.skills)
        .map((name) => ({ name, share: rows.find((r) => r.name === name)?.share ?? 0 }))
        .filter((r) => r.share < 10)
    : rows.filter((r) => r.kind !== "new" && r.share < 10).map((r) => ({ name: r.name, share: r.share }));

  const roleJobs = new Map<string, typeof perJob>();
  for (const p of perJob) for (const r of p.roles) roleJobs.set(r, [...(roleJobs.get(r) ?? []), p]);
  const byRole = [...roleJobs.entries()]
    .map(([id, list]) => {
      const counts = new Map<string, number>();
      for (const p of list) for (const s of namesOf(p.keys)) counts.set(s, (counts.get(s) ?? 0) + 1);
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6).map(([name, c]) => ({ name, share: pct(c, list.length) }));
      return { id, title: ROLE_BY_ID.get(id)?.title ?? id, jobs: list.length, top };
    })
    .sort((a, b) => b.jobs - a.jobs);

  return {
    at: now,
    source: opts.source ?? "naukri-import",
    demo: opts.source === "demo",
    filters,
    jobsAnalyzed: n,
    duplicatesRemoved: duplicates,
    jobsWithoutSkills,
    existingMatched: rows.filter((r) => r.kind !== "new").length,
    newDiscovered: suggestions.length,
    rows,
    suggestions,
    trending: rows.filter((r) => r.trending && r.confidence === "high").map((r) => r.name),
    highDemand: rows.filter((r) => r.kind !== "new" && r.share >= 30).map((r) => r.name),
    lowDemand,
    soft: [...soft.entries()].sort((a, b) => b[1] - a[1]).map(([name, c]) => ({ name, jobs: c, share: pct(c, n) })),
    byRole,
    jobs: summaries,
  };
}

/* ------------------------------------------------------------------ */
/* Catalog merge + validation                                          */
/* ------------------------------------------------------------------ */

export const MAX_MARKET_SKILLS = 300;
const CATS: SkillCategory[] = ["Languages", "Frontend", "Backend", "Databases", "Cloud & DevOps", "AI/ML", "Data", "CS Fundamentals", "Mobile", "Tools", "Domain"];
const SOURCES: JobSource[] = ["naukri-feed", "naukri-import", "demo"];

/**
 * Adds or refreshes market skills. The base catalog always wins: a skill whose name or
 * any spelling already exists in the static catalog is never added or overridden.
 */
export function mergeCatalog(active: MarketSkill[], incoming: MarketSkill[], now = new Date().toISOString()): MarketSkill[] {
  const out = new Map<string, MarketSkill>();
  for (const s of active) out.set(s.key, s);
  for (const s of incoming) {
    if (SKILL_BY_NAME.has(s.name) || inBaseCatalog(s.name) || BASE_INDEX.has(s.key)) continue;
    const cur = out.get(s.key) ?? [...out.values()].find((o) => o.name.toLowerCase() === s.name.toLowerCase() || o.aliases.some((a) => termKey(a) === s.key));
    if (cur) {
      out.set(cur.key, {
        ...cur,
        aliases: [...new Set([...cur.aliases, ...s.aliases])].slice(0, 12),
        lastUpdated: s.lastUpdated || now,
        jobs: s.jobs,
        share: s.share,
        roles: [...new Set([...cur.roles, ...s.roles])],
        source: s.source,
      });
    } else if (out.size < MAX_MARKET_SKILLS) {
      out.set(s.key, { ...s, firstSeen: s.firstSeen || now, lastUpdated: s.lastUpdated || now });
    }
  }
  return [...out.values()];
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100000, v)) : 0);

/** Validates persisted or imported catalog data; anything malformed is dropped, never trusted. */
export function sanitizeCatalog(raw: unknown): { catalog: MarketSkill[]; dropped: number } {
  if (!Array.isArray(raw)) return { catalog: [], dropped: raw === undefined ? 0 : 1 };
  const items: MarketSkill[] = [];
  for (const r of raw.slice(0, MAX_MARKET_SKILLS * 2)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const name = str(o.name, 40).trim();
    if (name.length < 2 || !/[a-z]/i.test(name) || /[\u0000-\u001f<>{}"`\\]/.test(name)) continue;
    const cat = CATS.includes(o.cat as SkillCategory) ? (o.cat as SkillCategory) : "Tools";
    const aliases = Array.isArray(o.aliases) ? o.aliases.map((a) => normalizeTerm(str(a, 40))).filter((a) => a.length > 1).slice(0, 12) : [];
    const roles = Array.isArray(o.roles) ? o.roles.filter((x): x is string => typeof x === "string" && ROLE_BY_ID.has(x)) : [];
    items.push({
      name,
      key: termKey(name),
      cat,
      aliases,
      source: SOURCES.includes(o.source as JobSource) ? (o.source as JobSource) : "naukri-import",
      firstSeen: str(o.firstSeen, 40),
      lastUpdated: str(o.lastUpdated, 40),
      jobs: num(o.jobs),
      share: Math.min(100, num(o.share)),
      roles,
    });
  }
  const catalog = mergeCatalog([], items);
  return { catalog, dropped: raw.length - catalog.length };
}

export interface MarketState {
  active: MarketSkill[];
  pending: MarketSkill[];
  report?: MarketReport;
  updatedAt?: string;
  loadError?: string;
}

export const EMPTY_MARKET: MarketState = { active: [], pending: [] };

/** Rehydration guard: corrupt localStorage data falls back to the base catalog instead of crashing. */
export function sanitizeMarketState(raw: unknown): MarketState {
  if (raw === undefined || raw === null) return EMPTY_MARKET;
  if (typeof raw !== "object") return { ...EMPTY_MARKET, loadError: "Saved market skills were unreadable and were ignored. The base catalog is still active." };
  const o = raw as Record<string, unknown>;
  const active = sanitizeCatalog(o.active);
  const pending = sanitizeCatalog(o.pending);
  const r = o.report as MarketReport | undefined;
  const report = r && typeof r === "object" && Array.isArray(r.rows) && typeof r.jobsAnalyzed === "number" && Array.isArray(r.suggestions) ? r : undefined;
  const dropped = active.dropped + pending.dropped + (o.report && !report ? 1 : 0);
  return {
    active: active.catalog,
    pending: pending.catalog.filter((p) => !active.catalog.some((a) => a.key === p.key)),
    report,
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : undefined,
    loadError: dropped ? `Ignored ${dropped} malformed saved market entr${dropped === 1 ? "y" : "ies"}. The base catalog is still active.` : undefined,
  };
}

export const demandFor = (catalog: MarketSkill[]) => catalog.map((m) => ({ name: m.name, share: m.share, roles: m.roles }));

export const ROLE_OPTIONS = ROLES.map((r) => ({ id: r.id, title: r.title }));
