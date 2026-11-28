import "server-only";
import { cleanBlock, cleanLine, safeUrl, toTagList } from "./jobs";
import { JOBICY_CATEGORIES, JOBICY_LOCATIONS, type JobicyFetchFilters, type JobicyJobRecord } from "./marketSkills";

/*
 * Official Jobicy Public Jobs API client.
 * Endpoint: https://jobicy.com/api/jobs
 * Documentation: https://jobicy.com/jobs-rss-feed
 *
 * Notes:
 * - No API key is required for the public remote jobs feed.
 * - Rate limit: 30 requests/second per IP (shared across Jobicy endpoints).
 * - Public feed returns remote job postings published in the last 7 days (max 100/page).
 * - Cursor pagination (`nextCursor` -> `cursor`) retrieves additional pages.
 */

export const JOBICY_ENDPOINT = "https://jobicy.com/api/jobs";
export const JOBICY_MAX_PAGE_SIZE = 100;
export const JOBICY_MAX_LIMIT = 200;
const REQUEST_TIMEOUT_MS = 15_000;
const PAGE_DELAY_MS = 350;

const VALID_INDUSTRIES = new Set(JOBICY_CATEGORIES.map((c) => c.slug).filter(Boolean));
const VALID_LOCATIONS = new Set(JOBICY_LOCATIONS.map((l) => l.slug).filter(Boolean));

export type JobicyErrorCode =
  | "invalid_params"
  | "rate_limited"
  | "timeout"
  | "unreachable"
  | "unavailable"
  | "invalid_response";

export class JobicyError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: JobicyErrorCode,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "JobicyError";
  }
}

export interface JobicyFetchResult {
  jobs: JobicyJobRecord[];
  stats: {
    received: number;
    invalid: number;
    duplicates: number;
    missingDescription: number;
    pagesFetched: number;
  };
  meta: {
    apiVersion?: string;
    lastUpdate?: string;
    hasMore: boolean;
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function validateJobicyFilters(raw: unknown): JobicyFetchFilters {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const cleanSlug = (v: unknown) =>
    typeof v === "string"
      ? v
          .toLowerCase()
          .replace(/[^a-z0-9,-]/g, "")
          .slice(0, 80)
      : "";

  const industryRaw = cleanSlug(o.industry);
  if (industryRaw) {
    const parts = industryRaw.split(",").filter(Boolean);
    if (!parts.every((p) => VALID_INDUSTRIES.has(p))) {
      throw new JobicyError(`Unsupported Jobicy category: "${industryRaw}".`, 400, "invalid_params");
    }
  }

  const geoRaw = cleanSlug(o.geo);
  if (geoRaw) {
    const parts = geoRaw.split(",").filter(Boolean);
    if (!parts.every((p) => VALID_LOCATIONS.has(p))) {
      throw new JobicyError(`Unsupported Jobicy location: "${geoRaw}".`, 400, "invalid_params");
    }
  }

  let tag: string | undefined;
  if (typeof o.tag === "string" && o.tag.trim()) {
    const cleaned = o.tag.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 70);
    if (cleaned.length < 2) {
      throw new JobicyError("Keyword tag filter must be at least 2 characters.", 400, "invalid_params");
    }
    tag = cleaned;
  }

  let limit = 50;
  if (o.limit !== undefined && o.limit !== null && o.limit !== "") {
    const parsed = Number(o.limit);
    if (!Number.isFinite(parsed) || parsed < 1) {
      throw new JobicyError("Job limit must be a positive number (1–200).", 400, "invalid_params");
    }
    limit = Math.min(JOBICY_MAX_LIMIT, Math.max(1, Math.floor(parsed)));
  }

  return {
    industry: industryRaw || undefined,
    geo: geoRaw || undefined,
    tag,
    limit,
  };
}

/**
 * Normalizes a raw Jobicy API job object into the minimal plain-text fields
 * CareerTwin needs for local skill extraction and source traceability.
 */
export function normalizeJobicyJob(raw: unknown): JobicyJobRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;

  const rawId = o.id;
  const id =
    typeof rawId === "number" && Number.isFinite(rawId)
      ? String(rawId)
      : typeof rawId === "string" && rawId.trim()
        ? cleanLine(rawId, 60)
        : "";
  if (!id) return null;

  const title = cleanLine(o.jobTitle, 160);
  const rawDesc = cleanBlock(o.jobDescription, 12_000);
  const excerpt = cleanBlock(o.jobExcerpt, 2_000);
  const hasDescription = rawDesc.length > 0;
  const description = rawDesc || excerpt;

  if (!title && !description) return null;

  const company = cleanLine(o.companyName, 120);
  const location = cleanLine(o.jobGeo, 120);
  const jobType = toTagList(o.jobType);
  const categories = toTagList(o.jobIndustry);
  const tags = toTagList(o.tags ?? o.jobTags);
  const level = cleanLine(o.jobLevel, 60) || undefined;
  const url = safeUrl(o.url);
  const pubDate = cleanLine(o.pubDate, 40) || undefined;

  return {
    id,
    title: title || "Untitled remote role",
    description,
    company,
    location,
    jobType,
    categories,
    tags,
    level,
    url,
    pubDate,
    hasDescription,
  };
}

export function dedupeJobicyJobs(jobs: JobicyJobRecord[]): { jobs: JobicyJobRecord[]; duplicates: number } {
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const out: JobicyJobRecord[] = [];

  for (const job of jobs) {
    const normUrl = job.url ? job.url.split(/[?#]/)[0].toLowerCase() : "";
    if (seenIds.has(job.id) || (normUrl && seenUrls.has(normUrl))) continue;
    seenIds.add(job.id);
    if (normUrl) seenUrls.add(normUrl);
    out.push(job);
  }

  return { jobs: out, duplicates: jobs.length - out.length };
}

interface JobicyApiPayload {
  success?: boolean;
  error?: string;
  apiVersion?: string;
  lastUpdate?: string;
  nextCursor?: string | null;
  hasMore?: boolean;
  jobs?: unknown[];
}

async function fetchJobicyPage(url: URL): Promise<JobicyApiPayload> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(url.toString(), {
        headers: {
          Accept: "application/json",
          "User-Agent": "CareerTwin/0.1 (Jobicy market-skills analyzer)",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new JobicyError(
        isTimeout ? "Jobicy API timed out after 15 seconds." : "Could not reach the Jobicy API.",
        isTimeout ? 504 : 502,
        isTimeout ? "timeout" : "unreachable",
      );
    }

    if (res.status === 429) {
      const retryAfter = Math.max(1, Number(res.headers.get("Retry-After")) || 2);
      if (attempt === 0 && retryAfter <= 2) {
        await sleep(retryAfter * 1000);
        continue;
      }
      throw new JobicyError(
        `Jobicy API rate limit reached. Please try again in ${retryAfter}s.`,
        429,
        "rate_limited",
        retryAfter,
      );
    }

    if (res.status === 503) {
      const retryAfter = Number(res.headers.get("Retry-After")) || undefined;
      throw new JobicyError("Jobicy API is temporarily unavailable (503). Please try again shortly.", 503, "unavailable", retryAfter);
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (contentType && !contentType.toLowerCase().includes("application/json")) {
      throw new JobicyError(`Jobicy API returned unexpected content (${res.status}).`, 502, "invalid_response");
    }

    let data: JobicyApiPayload;
    try {
      data = (await res.json()) as JobicyApiPayload;
    } catch {
      throw new JobicyError("Jobicy API returned invalid JSON.", 502, "invalid_response");
    }

    if (res.status === 400 || data.success === false) {
      const msg = typeof data.error === "string" && data.error ? data.error : `Jobicy API rejected query parameters (${res.status}).`;
      throw new JobicyError(msg, res.status === 400 ? 400 : 502, res.status === 400 ? "invalid_params" : "invalid_response");
    }

    if (!res.ok) {
      throw new JobicyError(`Jobicy API returned HTTP ${res.status}.`, 502, "unreachable");
    }

    if (!Array.isArray(data.jobs)) {
      throw new JobicyError("Jobicy API response did not include a jobs array.", 502, "invalid_response");
    }

    return data;
  }

  throw new JobicyError("Jobicy API rate limit reached.", 429, "rate_limited", 2);
}

export async function fetchJobicyJobs(filters: JobicyFetchFilters = {}): Promise<JobicyFetchResult> {
  const limit = Math.min(JOBICY_MAX_LIMIT, Math.max(1, filters.limit ?? 50));
  const collected: JobicyJobRecord[] = [];
  let received = 0;
  let invalid = 0;
  let missingDescription = 0;
  let pagesFetched = 0;
  let nextCursor: string | null | undefined = null;
  let apiVersion: string | undefined;
  let lastUpdate: string | undefined;
  let hasMore = false;

  do {
    const remaining = limit - collected.length;
    const count = Math.min(JOBICY_MAX_PAGE_SIZE, remaining);
    const url = new URL(JOBICY_ENDPOINT);
    url.searchParams.set("count", String(count));
    if (filters.industry) url.searchParams.set("industry", filters.industry);
    if (filters.geo) url.searchParams.set("geo", filters.geo);
    if (filters.tag) url.searchParams.set("tag", filters.tag);
    if (nextCursor) url.searchParams.set("cursor", nextCursor);

    const payload = await fetchJobicyPage(url);
    pagesFetched += 1;
    apiVersion = payload.apiVersion ?? apiVersion;
    lastUpdate = payload.lastUpdate ?? lastUpdate;
    hasMore = Boolean(payload.hasMore);
    nextCursor = payload.nextCursor ?? null;

    const pageJobs = payload.jobs ?? [];
    received += pageJobs.length;
    for (const raw of pageJobs) {
      const normalized = normalizeJobicyJob(raw);
      if (normalized) {
        if (!normalized.hasDescription) missingDescription += 1;
        collected.push(normalized);
      } else {
        invalid += 1;
      }
    }

    if (nextCursor && collected.length < limit && pagesFetched < 3) {
      await sleep(PAGE_DELAY_MS);
    } else {
      break;
    }
  } while (nextCursor && collected.length < limit);

  const deduped = dedupeJobicyJobs(collected);
  return {
    jobs: deduped.jobs.slice(0, limit),
    stats: {
      received,
      invalid,
      duplicates: deduped.duplicates,
      missingDescription,
      pagesFetched,
    },
    meta: {
      apiVersion,
      lastUpdate,
      hasMore,
    },
  };
}
