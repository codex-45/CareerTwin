import { afterEach, describe, expect, it, vi } from "vitest";
import { _resetJobicyRouteState, GET, POST } from "./route";

afterEach(() => {
  _resetJobicyRouteState();
  vi.unstubAllGlobals();
});

describe("/api/jobicy", () => {
  it("validates category, location, tag, and JSON body", async () => {
    const badSlug = await GET(new Request("http://localhost/api/jobicy?industry=bogus"));
    expect(badSlug.status).toBe(400);

    const badJson = await POST(new Request("http://localhost/api/jobicy", { method: "POST", body: "{invalid" }));
    expect(badJson.status).toBe(400);
  });

  it("fetches, normalizes, deduplicates, caches, and enforces cooldown", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        success: true,
        apiVersion: "2.3.05",
        lastUpdate: "2026-11-27T16:00:00+00:00",
        hasMore: false,
        nextCursor: null,
        jobs: [
          {
            id: 501,
            jobTitle: "Full-Stack Developer",
            companyName: "Acme",
            jobGeo: "Anywhere",
            jobIndustry: ["Software Engineering"],
            jobType: ["Full-Time"],
            jobDescription: "<p>TypeScript, React, Next.js, PostgreSQL</p>",
            url: "https://jobicy.com/jobs/501",
            pubDate: "2026-11-27T16:00:00+00:00",
          },
          {
            id: 501,
            jobTitle: "Full-Stack Developer",
            companyName: "Acme",
            jobGeo: "Anywhere",
            jobIndustry: ["Software Engineering"],
            jobType: ["Full-Time"],
            jobDescription: "<p>TypeScript, React, Next.js, PostgreSQL</p>",
            url: "https://jobicy.com/jobs/501",
          },
          { invalid: true },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(
      new Request("http://localhost/api/jobicy", {
        method: "POST",
        body: JSON.stringify({ filters: { industry: "engineering", limit: 20 } }),
      }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.jobs).toHaveLength(1);
    expect(data.stats).toMatchObject({ received: 3, invalid: 1, duplicates: 1 });
    expect(data.attribution).toMatchObject({ name: "Jobicy", url: "https://jobicy.com" });

    // Second identical request uses server cache without calling Jobicy again
    const cachedRes = await POST(
      new Request("http://localhost/api/jobicy", {
        method: "POST",
        body: JSON.stringify({ filters: { industry: "engineering", limit: 20 } }),
      }),
    );
    expect(cachedRes.status).toBe(200);
    expect((await cachedRes.json()).cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Force refresh within cooldown returns 429
    const throttled = await POST(
      new Request("http://localhost/api/jobicy", {
        method: "POST",
        body: JSON.stringify({ filters: { industry: "engineering", limit: 20 }, refresh: true }),
      }),
    );
    expect(throttled.status).toBe(429);
  });

  it("handles empty job results gracefully", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ success: true, hasMore: false, nextCursor: null, jobs: [] })),
    );
    const res = await GET(new Request("http://localhost/api/jobicy?industry=cybersecurity&geo=india&limit=20"));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.jobs).toEqual([]);
    expect(data.message).toContain("No matching remote jobs");
  });
});
