import { dedupeJobs, filterJobs, parseImport, type JobFilters, type JobPosting, type JobSource } from "@/lib/jobs";
import { DEMO_JOBS } from "@/lib/market-demo";
import { FeedError, feedConfigured, fetchFeed } from "@/lib/naukri-feed";
import { ROLE_BY_ID } from "@/lib/roles";

const MAX_BODY = 600_000;
const FEED_COOLDOWN_MS = 10_000;
const lastFeedCall = new Map<string, number>();
let feedInFlight = false;

const POLICY =
  "Naukri has no public job-search API and its Terms prohibit automated extraction without written authorisation, so CareerTwin never scrapes naukri.com. Live fetching needs an authorised feed (NAUKRI_FEED_URL); otherwise paste or import postings you opened on Naukri.";

export function GET() {
  return Response.json({ feedConfigured: feedConfigured(), policy: POLICY });
}

type Mode = "feed" | "import" | "demo";

function readFilters(raw: unknown): JobFilters {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80) : "");
  const role = s(o.role);
  return { role: ROLE_BY_ID.has(role) ? role : undefined, location: s(o.location) || undefined, keywords: s(o.keywords) || undefined };
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "Import is too large (max ~600 KB). Split it into smaller batches.", code: "too_large" }, { status: 413 });
  let body: { mode?: unknown; filters?: unknown; text?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Request body must be JSON.", code: "invalid" }, { status: 400 });
  }
  const mode = body.mode as Mode;
  if (!["feed", "import", "demo"].includes(mode)) return Response.json({ error: "mode must be feed, import or demo.", code: "invalid" }, { status: 400 });
  const filters = readFilters(body.filters);

  let jobs: JobPosting[] = [];
  let invalid = 0;
  let source: JobSource;

  if (mode === "feed") {
    source = "naukri-feed";
    if (!feedConfigured()) return Response.json({ error: POLICY, code: "not_configured" }, { status: 503 });
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    const wait = (lastFeedCall.get(ip) ?? 0) + FEED_COOLDOWN_MS - Date.now();
    if (feedInFlight || wait > 0) {
      const retryAfter = Math.max(1, Math.ceil(wait / 1000));
      return Response.json({ error: `Please wait ${retryAfter}s before fetching again.`, code: "rate_limited", retryAfter }, { status: 429, headers: { "Retry-After": String(retryAfter) } });
    }
    lastFeedCall.set(ip, Date.now());
    feedInFlight = true;
    try {
      ({ jobs, invalid } = await fetchFeed(filters, filters.role ? ROLE_BY_ID.get(filters.role)?.title : undefined));
    } catch (e) {
      if (e instanceof FeedError) return Response.json({ error: e.message, code: e.code, retryAfter: e.retryAfter }, { status: e.status });
      return Response.json({ error: "Unexpected error while reading the job feed.", code: "unreachable" }, { status: 502 });
    } finally {
      feedInFlight = false;
    }
  } else if (mode === "import") {
    source = "naukri-import";
    if (typeof body.text !== "string" || !body.text.trim()) return Response.json({ error: "Paste at least one job posting to import.", code: "no_jobs" }, { status: 400 });
    ({ jobs, invalid } = parseImport(body.text));
  } else {
    source = "demo";
    jobs = DEMO_JOBS;
  }

  const received = jobs.length + invalid;
  const deduped = dedupeJobs(jobs);
  const filtered = filterJobs(deduped.jobs, filters);
  const stats = { received, invalid, duplicates: deduped.duplicates, filteredOut: filtered.filteredOut };
  if (!filtered.jobs.length) {
    const why = !received ? "No job postings were found in the source." : invalid === received ? "None of the postings had a readable title or description." : "No postings match the selected role, location and keywords.";
    return Response.json({ error: why, code: "no_jobs", stats }, { status: 404 });
  }
  return Response.json({ jobs: filtered.jobs, source, demo: source === "demo", stats });
}
