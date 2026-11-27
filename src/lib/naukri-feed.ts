import "server-only";
import { MAX_JOBS, normalizeJob, type JobFilters, type JobPosting } from "./jobs";

/*
 * Naukri has no public job-search API, and its Terms prohibit extracting data with
 * spiders/crawlers or other automated processes without written authorisation from
 * Info Edge. CareerTwin therefore never scrapes naukri.com. Live fetching only runs
 * when an operator configures a feed they are authorised to use (a Naukri/Info Edge
 * partner export, or a licensed provider) via NAUKRI_FEED_URL. The feed contract is
 * CareerTwin's own: GET <url>?role=&location=&q=&limit= returning a JSON array of jobs
 * (or { "jobs": [...] }); see README "Naukri market skills".
 */

export class FeedError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: "not_configured" | "unauthorized" | "rate_limited" | "timeout" | "unreachable" | "invalid",
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export const feedConfigured = () => !!process.env.NAUKRI_FEED_URL?.trim();

export async function fetchFeed(filters: JobFilters, roleTitle?: string): Promise<{ jobs: JobPosting[]; invalid: number }> {
  const base = process.env.NAUKRI_FEED_URL?.trim();
  if (!base) throw new FeedError("No authorised Naukri feed is configured on this server.", 503, "not_configured");
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new FeedError("NAUKRI_FEED_URL is not a valid URL.", 500, "not_configured");
  }
  if (roleTitle) url.searchParams.set("role", roleTitle);
  if (filters.location) url.searchParams.set("location", filters.location);
  if (filters.keywords) url.searchParams.set("q", filters.keywords);
  url.searchParams.set("limit", String(MAX_JOBS));

  const headers: Record<string, string> = { Accept: "application/json", "User-Agent": "CareerTwin/0.1 (authorised feed client)" };
  const token = process.env.NAUKRI_FEED_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(15000), cache: "no-store", redirect: "error" });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new FeedError(timeout ? "The job feed did not respond within 15 seconds." : "Could not reach the job feed.", 504, timeout ? "timeout" : "unreachable");
  }
  if (res.status === 401 || res.status === 403) throw new FeedError("The job feed rejected this server's credentials.", 502, "unauthorized");
  if (res.status === 429) {
    const retry = Number(res.headers.get("retry-after")) || 60;
    throw new FeedError(`The job feed is rate-limiting requests. Try again in ${retry}s.`, 429, "rate_limited", retry);
  }
  if (!res.ok) throw new FeedError(`The job feed returned HTTP ${res.status}.`, 502, "unreachable");

  const length = Number(res.headers.get("content-length"));
  if (length > 5_000_000) throw new FeedError("The job feed response is too large.", 502, "invalid");
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new FeedError("The job feed returned data that is not JSON.", 502, "invalid");
  }
  const list = Array.isArray(body) ? body : Array.isArray((body as { jobs?: unknown })?.jobs) ? (body as { jobs: unknown[] }).jobs : null;
  if (!list) throw new FeedError("The job feed response has no jobs array.", 502, "invalid");

  const jobs: JobPosting[] = [];
  let invalid = 0;
  for (const raw of list.slice(0, MAX_JOBS)) {
    const j = normalizeJob(raw, "naukri-feed");
    if (j) jobs.push(j);
    else invalid++;
  }
  return { jobs, invalid };
}
