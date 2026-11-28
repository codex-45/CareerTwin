import { fetchJobicyJobs, JobicyError, validateJobicyFilters } from "@/lib/jobicy";
import { JOBICY_ATTRIBUTION, jobicyQueryKey } from "@/lib/marketSkills";

const COOLDOWN_MS = 4_000;
const SERVER_CACHE_TTL_MS = 5 * 60 * 1000;

interface CachedEntry {
  at: number;
  payload: Record<string, unknown>;
}

const lastCallByIp = new Map<string, number>();
const serverCache = new Map<string, CachedEntry>();
let inFlight = false;

/** Test helper to clear rate-limit and server cache state between isolated test cases. */
export function _resetJobicyRouteState() {
  lastCallByIp.clear();
  serverCache.clear();
  inFlight = false;
}

async function handleRequest(rawFilters: unknown, req: Request, forceRefresh: boolean) {
  let filters;
  try {
    filters = validateJobicyFilters(rawFilters);
  } catch (err) {
    if (err instanceof JobicyError) {
      return Response.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return Response.json({ error: "Invalid Jobicy request parameters.", code: "invalid_params" }, { status: 400 });
  }

  const key = jobicyQueryKey(filters);
  const cached = serverCache.get(key);
  if (!forceRefresh && cached && Date.now() - cached.at < SERVER_CACHE_TTL_MS) {
    return Response.json({ ...cached.payload, cached: true });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const waitMs = (lastCallByIp.get(ip) ?? 0) + COOLDOWN_MS - Date.now();
  if (inFlight || waitMs > 0) {
    const retryAfter = Math.max(1, Math.ceil(waitMs / 1000));
    return Response.json(
      { error: `Please wait ${retryAfter}s before fetching Jobicy again.`, code: "rate_limited", retryAfter },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }

  lastCallByIp.set(ip, Date.now());
  inFlight = true;
  try {
    const result = await fetchJobicyJobs(filters);
    const payload = {
      jobs: result.jobs,
      stats: result.stats,
      meta: result.meta,
      filters,
      attribution: JOBICY_ATTRIBUTION,
      cached: false,
      ...(result.jobs.length === 0 ? { message: "No matching remote jobs found on Jobicy for the selected filters." } : {}),
    };
    serverCache.set(key, { at: Date.now(), payload });
    return Response.json(payload);
  } catch (err) {
    if (err instanceof JobicyError) {
      const headers = err.retryAfter ? { "Retry-After": String(err.retryAfter) } : undefined;
      return Response.json({ error: err.message, code: err.code, retryAfter: err.retryAfter }, { status: err.status, headers });
    }
    return Response.json({ error: "Unexpected error while fetching Jobicy listings.", code: "unreachable" }, { status: 502 });
  } finally {
    inFlight = false;
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const forceRefresh = searchParams.get("refresh") === "true" || searchParams.get("refresh") === "1";
  return handleRequest(
    {
      industry: searchParams.get("industry") ?? undefined,
      geo: searchParams.get("geo") ?? undefined,
      tag: searchParams.get("tag") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
    },
    req,
    forceRefresh,
  );
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Request body must be valid JSON.", code: "invalid_params" }, { status: 400 });
  }
  const forceRefresh = body.refresh === true;
  return handleRequest(body.filters ?? body, req, forceRefresh);
}
