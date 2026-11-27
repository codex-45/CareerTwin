import { ROLE_BY_ID, detectRole } from "./roles";

/* Job postings are untrusted input: every field is coerced to plain, length-capped
   text and is only ever used as data for local pattern matching. */

export type JobSource = "naukri-feed" | "naukri-import" | "demo";

export interface JobPosting {
  id: string;
  title: string;
  company: string;
  location: string;
  description: string;
  keySkills: string[];
  preferredSkills: string[];
  experience: string;
  url?: string;
  source: JobSource;
}

export interface JobFilters {
  role?: string;
  location?: string;
  keywords?: string;
}

export const MAX_JOBS = 200;
const MAX_DESC = 12000;
const MAX_TAGS = 60;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

function stripMarkup(v: string): string {
  return v
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|li|div|h\d|tr)>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, " ");
}

/** Single-line field: no markup, no control characters, collapsed whitespace. */
export function cleanLine(v: unknown, max = 200): string {
  if (typeof v === "number") v = String(v);
  if (typeof v !== "string") return "";
  return stripMarkup(v).replace(/\s+/g, " ").trim().slice(0, max);
}

/** Multi-line field: keeps line breaks because skill lists are often one per line. */
export function cleanBlock(v: unknown, max = MAX_DESC): string {
  if (typeof v !== "string") return "";
  return stripMarkup(v)
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

export function safeUrl(v: unknown): string | undefined {
  if (typeof v !== "string" || v.length > 500) return undefined;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}

export function toTagList(v: unknown): string[] {
  const raw: unknown[] = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;|•\n]/) : [];
  const out: string[] = [];
  for (const item of raw) {
    const label = typeof item === "object" && item !== null && "label" in item ? (item as { label: unknown }).label : item;
    const t = cleanLine(label, 60).replace(/^[*\s-]+|[*\s.]+$/g, "");
    if (t.length >= 1 && t.length <= 40 && !out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

const canon = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

function pick(o: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k];
  return undefined;
}

const EXP_RE = /\b\d{1,2}\s*(?:-|to|–)\s*\d{1,2}\s*(?:yrs?|years?)\b|\b\d{1,2}\+?\s*(?:yrs?|years?)\b|\bfreshers?\b/i;

/** Accepts one job object from a feed or JSON import; returns null when unusable. */
export function normalizeJob(raw: unknown, source: JobSource): JobPosting | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const title = cleanLine(pick(o, ["title", "jobTitle", "designation", "position", "name"]), 160);
  const description = cleanBlock(pick(o, ["description", "jobDescription", "jd", "summary", "details"]));
  const loc = pick(o, ["location", "locations", "jobLocation", "city", "placeholders"]);
  const location = Array.isArray(loc) ? toTagList(loc).join(", ").slice(0, 160) : cleanLine(loc, 160);
  const keySkills = toTagList(pick(o, ["keySkills", "skills", "tagsAndSkills", "requiredSkills", "mustHave"]));
  const preferredSkills = toTagList(pick(o, ["preferredSkills", "goodToHave", "niceToHave", "optionalSkills"]));
  if (!title && description.length < 40 && keySkills.length === 0) return null;
  const company = cleanLine(pick(o, ["company", "companyName", "employer", "organization"]), 120);
  const experience = cleanLine(pick(o, ["experience", "experienceText", "exp", "experienceRequired"]), 60) || (description.match(EXP_RE)?.[0] ?? "");
  const url = safeUrl(pick(o, ["url", "jdURL", "jobUrl", "link", "applyUrl"]));
  const id = hash(url ?? `${title}|${company}|${location}|${description.slice(0, 300)}`);
  return { id, title: title || "Untitled posting", company, location, description, keySkills, preferredSkills, experience, url, source };
}

/* ------------------------------------------------------------------ */
/* Import: pasted Naukri postings or an exported JSON file             */
/* ------------------------------------------------------------------ */

const LABELS: [keyof Pick<JobPosting, "title" | "company" | "location" | "experience" | "url">, RegExp][] = [
  ["title", /^(?:job\s*title|title|role|designation|position)\s*[:–-]\s*(.+)$/i],
  ["company", /^(?:company|employer|organi[sz]ation|hiring company)\s*[:–-]\s*(.+)$/i],
  ["location", /^(?:job\s*location|locations?|city)\s*[:–-]\s*(.+)$/i],
  ["experience", /^(?:experience(?:\s*required)?|exp)\s*[:–-]\s*(.+)$/i],
  ["url", /^(?:url|link|job\s*(?:url|link)|apply(?:\s*link)?)\s*[:–-]\s*(\S+)$/i],
];
const KEY_SKILLS = /^(?:key\s*skills|skills(?:\s*required)?|required\s*skills|must[- ]have(?:\s*skills)?|tech(?:nology)?\s*stack)\s*(?:[:–-]\s*(.*))?$/i;
const PREFERRED = /^(?:preferred(?:\s*(?:key)?\s*skills)?|good[- ]to[- ]have(?:\s*skills)?|nice[- ]to[- ]have(?:\s*skills)?)\s*(?:[:–-]\s*(.*))?$/i;
const SECTION_BREAK = /^(?:job\s*description|about\s*(?:the\s*)?(?:company|role|job)|responsibilities|role\s*&?\s*responsibilities|requirements|qualifications|education|benefits|perks|industry\s*type|department|employment\s*type|role\s*category)\b/i;

function parseBlock(block: string): Record<string, unknown> | null {
  const text = cleanBlock(block);
  if (text.length < 20) return null;
  const out: Record<string, unknown> = {};
  const keySkills: string[] = [];
  const preferred: string[] = [];
  let collecting: string[] | null = null;
  let firstPlain = "";
  // Metadata lines (company, location, URL…) are kept out of the description so a company
  // name like "Acme Payments" is not mistaken for a skill requirement.
  const body: string[] = [];
  for (const line of text.split("\n")) {
    const l = line.trim();
    if (!l) {
      collecting = null;
      continue;
    }
    const label = LABELS.find(([, re]) => re.test(l));
    if (label) {
      out[label[0]] ??= l.match(label[1])![1].trim();
      collecting = null;
      continue;
    }
    body.push(l);
    const ks = l.match(KEY_SKILLS);
    const pf = l.match(PREFERRED);
    if (ks || pf) {
      collecting = ks ? keySkills : preferred;
      const inline = (ks ?? pf)![1];
      if (inline) {
        collecting.push(...toTagList(inline));
        collecting = null;
      }
      continue;
    }
    if (collecting) {
      if (SECTION_BREAK.test(l) || l.length > 45 || /[.:]$/.test(l)) collecting = null;
      else {
        // Naukri marks preferred chips with a star.
        if (/^\*|\*$/.test(l)) preferred.push(...toTagList(l));
        else collecting.push(...toTagList(l));
        continue;
      }
    }
    if (!firstPlain && l.length <= 120 && !SECTION_BREAK.test(l)) firstPlain = l;
  }
  out.title ??= firstPlain;
  out.description = body.join("\n");
  out.keySkills = keySkills;
  out.preferredSkills = preferred;
  return out;
}

export function splitPostings(text: string): string[] {
  const t = text.replace(/\r/g, "");
  let blocks = t.split(/\n\s*(?:-{3,}|={3,}|\*{3,}|_{3,})\s*\n/);
  if (blocks.length === 1) {
    const starts = [...t.matchAll(/^(?:job\s*title|title|designation)\s*[:–-]/gim)].map((m) => m.index!);
    if (starts.length > 1) blocks = starts.map((s, i) => t.slice(s, starts[i + 1]));
  }
  return blocks.map((b) => b.trim()).filter(Boolean);
}

export function parseImport(input: string): { jobs: JobPosting[]; invalid: number } {
  const text = input.trim();
  if (!text) return { jobs: [], invalid: 0 };
  let raws: unknown[] | null = null;
  if (/^[[{]/.test(text)) {
    try {
      const parsed: unknown = JSON.parse(text);
      raws = Array.isArray(parsed) ? parsed : Array.isArray((parsed as { jobs?: unknown })?.jobs) ? (parsed as { jobs: unknown[] }).jobs : [parsed];
    } catch {
      raws = null;
    }
  }
  raws ??= splitPostings(text).map(parseBlock);
  const jobs: JobPosting[] = [];
  let invalid = 0;
  for (const r of raws.slice(0, MAX_JOBS * 2)) {
    const j = normalizeJob(r, "naukri-import");
    if (j) jobs.push(j);
    else invalid++;
  }
  return { jobs, invalid };
}

/* ------------------------------------------------------------------ */
/* Dedup + filters                                                     */
/* ------------------------------------------------------------------ */

export function dedupeJobs(jobs: JobPosting[]): { jobs: JobPosting[]; duplicates: number } {
  const seen = new Set<string>();
  const out: JobPosting[] = [];
  for (const j of jobs) {
    const keys = [
      j.url ? `u:${j.url.split(/[?#]/)[0].toLowerCase()}` : "",
      `t:${canon(j.title)}|${canon(j.company)}|${canon(j.location)}`,
      j.description.length > 200 ? `d:${canon(j.description).slice(0, 400)}` : "",
    ].filter(Boolean);
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(j);
  }
  return { jobs: out, duplicates: jobs.length - out.length };
}

const CITY_ALIASES: string[][] = [
  ["bangalore", "bengaluru"],
  ["gurgaon", "gurugram"],
  ["mumbai", "bombay"],
  ["chennai", "madras"],
  ["kolkata", "calcutta"],
  ["delhi", "ncr", "new delhi", "noida"],
];

function locationMatches(job: JobPosting, wanted: string): boolean {
  const w = wanted.trim().toLowerCase();
  if (!w) return true;
  const where = `${job.location} ${job.location ? "" : job.description.slice(0, 600)}`.toLowerCase();
  const group = CITY_ALIASES.find((g) => g.includes(w)) ?? [w];
  return group.some((c) => where.includes(c)) || (/remote|work from home|wfh/.test(w) && /remote|work from home|wfh/.test(where));
}

export const jobRoleId = (j: JobPosting) => detectRole(`${j.title}\n${j.description}`).id;

export function filterJobs(jobs: JobPosting[], f: JobFilters): { jobs: JobPosting[]; filteredOut: number } {
  const role = f.role ? ROLE_BY_ID.get(f.role) : undefined;
  const terms = (f.keywords ?? "").toLowerCase().split(/[,\s]+/).filter((t) => t.length > 1);
  const out = jobs.filter((j) => {
    if (role && !role.match.test(j.title) && jobRoleId(j) !== role.id) return false;
    if (f.location && !locationMatches(j, f.location)) return false;
    if (terms.length) {
      const hay = `${j.title} ${j.description} ${j.keySkills.join(" ")} ${j.preferredSkills.join(" ")}`.toLowerCase();
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
  return { jobs: out, filteredOut: jobs.length - out.length };
}
