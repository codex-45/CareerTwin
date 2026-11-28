import { afterEach, describe, expect, it, vi } from "vitest";
import { dedupeJobicyJobs, fetchJobicyJobs, JobicyError, normalizeJobicyJob, validateJobicyFilters } from "./jobicy";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("validateJobicyFilters", () => {
  it("accepts valid Jobicy category, location, tag, and limit", () => {
    expect(validateJobicyFilters({ industry: "engineering", geo: "usa,europe", tag: "python", limit: 150 })).toEqual({
      industry: "engineering",
      geo: "usa,europe",
      tag: "python",
      limit: 150,
    });
  });

  it("clamps limit to 200 and rejects invalid slugs or 1-char tags", () => {
    expect(validateJobicyFilters({ limit: 999 }).limit).toBe(200);
    expect(() => validateJobicyFilters({ industry: "not-a-real-slug" })).toThrow(JobicyError);
    expect(() => validateJobicyFilters({ geo: "mars" })).toThrow(JobicyError);
    expect(() => validateJobicyFilters({ tag: "a" })).toThrow(JobicyError);
  });
});

describe("normalizeJobicyJob", () => {
  it("strips HTML, keeps plain text, and omits unnecessary upstream fields", () => {
    const normalized = normalizeJobicyJob({
      id: 164580,
      url: "https://jobicy.com/jobs/164580-software-engineer-16",
      jobSlug: "164580-software-engineer-16",
      jobTitle: "Software Engineer",
      companyName: "Vonage",
      companyLogo: "https://jobicy.com/logo.png",
      jobIndustry: ["Software Engineering"],
      jobType: ["Full-Time"],
      jobGeo: "Spain",
      jobLevel: "Midweight",
      jobDescription: "<p>Build APIs with <b>TypeScript</b> &amp; Node.js.</p><script>alert(1)</script>",
      pubDate: "2026-11-27T16:26:24+00:00",
      salaryMin: 70000,
    });

    expect(normalized).toEqual({
      id: "164580",
      title: "Software Engineer",
      description: "Build APIs with TypeScript & Node.js.",
      company: "Vonage",
      location: "Spain",
      jobType: ["Full-Time"],
      categories: ["Software Engineering"],
      tags: [],
      level: "Midweight",
      url: "https://jobicy.com/jobs/164580-software-engineer-16",
      pubDate: "2026-11-27T16:26:24+00:00",
      hasDescription: true,
    });
    expect((normalized as unknown as Record<string, unknown>).companyLogo).toBeUndefined();
    expect((normalized as unknown as Record<string, unknown>).salaryMin).toBeUndefined();
  });

  it("handles missing jobDescription using excerpt and flags hasDescription=false", () => {
    const normalized = normalizeJobicyJob({
      id: 999,
      jobTitle: "Backend Developer",
      jobExcerpt: "Work on Python microservices.",
      companyName: "RemoteCo",
    });
    expect(normalized).toMatchObject({ id: "999", hasDescription: false, description: "Work on Python microservices." });
  });

  it("rejects malformed records without id or content", () => {
    expect(normalizeJobicyJob(null)).toBeNull();
    expect(normalizeJobicyJob({ jobTitle: "No ID" })).toBeNull();
    expect(normalizeJobicyJob({ id: 1 })).toBeNull();
  });
});

describe("dedupeJobicyJobs", () => {
  it("removes duplicates by Jobicy ID and URL", () => {
    const a = normalizeJobicyJob({ id: 1, jobTitle: "Eng 1", jobDescription: "Python", url: "https://jobicy.com/jobs/1" })!;
    const b = normalizeJobicyJob({ id: 1, jobTitle: "Eng 1 dup", jobDescription: "Python", url: "https://jobicy.com/jobs/1" })!;
    const c = normalizeJobicyJob({ id: 2, jobTitle: "Eng 2", jobDescription: "React", url: "https://jobicy.com/jobs/1?utm=x" })!;
    const d = normalizeJobicyJob({ id: 3, jobTitle: "Eng 3", jobDescription: "Go", url: "https://jobicy.com/jobs/3" })!;

    const res = dedupeJobicyJobs([a, b, c, d]);
    expect(res.jobs.map((j) => j.id)).toEqual(["1", "3"]);
    expect(res.duplicates).toBe(2);
  });
});

describe("fetchJobicyJobs", () => {
  it("supports cursor pagination up to requested limit and deduplicates across pages", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          apiVersion: "2.3.05",
          hasMore: true,
          nextCursor: "cursor-page-2",
          jobs: [
            { id: 101, jobTitle: "Python Engineer", jobDescription: "Python and FastAPI", url: "https://jobicy.com/jobs/101" },
            { id: 102, jobTitle: "React Engineer", jobDescription: "React and TypeScript", url: "https://jobicy.com/jobs/102" },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          apiVersion: "2.3.05",
          hasMore: false,
          nextCursor: null,
          jobs: [
            { id: 102, jobTitle: "React Engineer", jobDescription: "React and TypeScript", url: "https://jobicy.com/jobs/102" },
            { id: 103, jobTitle: "DevOps Engineer", jobDescription: "Kubernetes and AWS", url: "https://jobicy.com/jobs/103" },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const res = await fetchJobicyJobs({ industry: "engineering", limit: 150 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("cursor=cursor-page-2");
    expect(res.jobs.map((j) => j.id)).toEqual(["101", "102", "103"]);
    expect(res.stats).toMatchObject({ received: 4, duplicates: 1, pagesFetched: 2 });
  });

  it("maps 429 rate limit, non-JSON error pages, and network timeouts cleanly", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Too Many Requests", { status: 429, headers: { "Retry-After": "15" } })));
    await expect(fetchJobicyJobs({ limit: 10 })).rejects.toMatchObject({ code: "rate_limited", status: 429, retryAfter: 15 });

    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Bad Gateway</html>", { status: 502, headers: { "Content-Type": "text/html" } })));
    await expect(fetchJobicyJobs({ limit: 10 })).rejects.toMatchObject({ code: "invalid_response", status: 502 });

    const abortErr = new Error("Timed out");
    abortErr.name = "TimeoutError";
    vi.stubGlobal("fetch", vi.fn(async () => { throw abortErr; }));
    await expect(fetchJobicyJobs({ limit: 10 })).rejects.toMatchObject({ code: "timeout", status: 504 });
  });
});
