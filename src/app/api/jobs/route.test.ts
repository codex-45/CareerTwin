import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const post = (body: unknown) => POST(new Request("http://localhost/api/jobs", { method: "POST", body: JSON.stringify(body) }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("/api/jobs", () => {
  it("reports that no authorised feed is configured by default", async () => {
    const res = await GET();
    expect(await res.json()).toMatchObject({ feedConfigured: false });
  });

  it("refuses live fetching without an authorised feed instead of scraping", async () => {
    const res = await post({ mode: "feed", filters: {} });
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("not_configured");
  });

  it("returns clearly labelled demo postings with duplicates removed", async () => {
    const res = await post({ mode: "demo", filters: {} });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.demo).toBe(true);
    expect(data.stats.duplicates).toBe(1);
    expect(data.jobs.every((j: { source: string; company: string }) => j.source === "demo" && j.company.includes("(demo)"))).toBe(true);
  });

  it("applies role and location filters", async () => {
    const data = await (await post({ mode: "demo", filters: { role: "data-analyst", location: "Hyderabad" } })).json();
    expect(data.jobs.map((j: { title: string }) => j.title)).toEqual(["Data Analyst"]);
  });

  it("reports when no postings match", async () => {
    const res = await post({ mode: "demo", filters: { location: "Antarctica" } });
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("no_jobs");
  });

  it("validates import input", async () => {
    expect((await post({ mode: "import", text: "" })).status).toBe(400);
    expect((await post({ mode: "nope" })).status).toBe(400);
    const bad = await POST(new Request("http://localhost/api/jobs", { method: "POST", body: "{not json" }));
    expect(bad.status).toBe(400);
  });

  it("reads an authorised feed and maps timeouts and rate limits to clear errors", async () => {
    vi.stubEnv("NAUKRI_FEED_URL", "https://feed.example.test/jobs");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ jobs: [{ title: "SDE", description: "Java, Spring Boot and Kafka", location: "Bengaluru" }, { junk: true }] })));
    const ok = await post({ mode: "feed", filters: { location: "Bangalore" } });
    const data = await ok.json();
    expect(ok.status).toBe(200);
    expect(data).toMatchObject({ source: "naukri-feed", demo: false, stats: { invalid: 1 } });

    const again = await post({ mode: "feed", filters: {} });
    expect(again.status).toBe(429);
  });
});
