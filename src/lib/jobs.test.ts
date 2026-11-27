import { describe, expect, it } from "vitest";
import { cleanBlock, dedupeJobs, filterJobs, normalizeJob, parseImport, safeUrl, toTagList } from "./jobs";

const PASTE = `Job Title: Backend Developer
Company: Example Payments
Location: Bangalore
Experience: 1-3 Yrs
URL: https://www.naukri.com/job-listings-backend-developer-123
Key Skills
Java
Spring Boot
Kafka*
Job description
Build payment APIs with Java and Kafka.
---
Data Analyst
Company: Example Insights
Location: Hyderabad
Key Skills: SQL, Power BI, Snowflake
Analyse funnels with SQL.`;

describe("sanitising", () => {
  it("strips markup, scripts and control characters", () => {
    expect(cleanBlock("<p>Hello <b>world</b></p><script>alert(1)</script>\u0007ok")).toBe("Hello world\n ok".replace("\n ", "\n"));
  });
  it("only allows http(s) URLs", () => {
    expect(safeUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeUrl("https://www.naukri.com/x")).toBe("https://www.naukri.com/x");
  });
  it("splits comma strings and object tags", () => {
    expect(toTagList("Java, Spring Boot ; Kafka")).toEqual(["Java", "Spring Boot", "Kafka"]);
    expect(toTagList([{ label: "Python" }, "SQL", 5])).toEqual(["Python", "SQL", "5"]);
  });
  it("rejects objects with no usable content", () => {
    expect(normalizeJob({ foo: "bar" }, "naukri-feed")).toBeNull();
    expect(normalizeJob("text", "naukri-feed")).toBeNull();
  });
  it("maps common feed field names", () => {
    const j = normalizeJob({ jobTitle: "SDE 1", companyName: "Acme", placeholders: ["Pune", "Remote"], jobDescription: "<li>Go</li>", tagsAndSkills: "go,grpc", jdURL: "https://x.test/1" }, "naukri-feed")!;
    expect(j).toMatchObject({ title: "SDE 1", company: "Acme", location: "Pune, Remote", keySkills: ["go", "grpc"], url: "https://x.test/1", source: "naukri-feed" });
  });
});

describe("parseImport", () => {
  it("parses pasted Naukri postings with labels and skill chips", () => {
    const { jobs, invalid } = parseImport(PASTE);
    expect(invalid).toBe(0);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({ title: "Backend Developer", company: "Example Payments", location: "Bangalore", experience: "1-3 Yrs", keySkills: ["Java", "Spring Boot"], preferredSkills: ["Kafka"] });
    expect(jobs[0].url).toContain("naukri.com");
    expect(jobs[1]).toMatchObject({ title: "Data Analyst", keySkills: ["SQL", "Power BI", "Snowflake"] });
    expect(jobs[0].description).not.toContain("Example Payments");
  });
  it("accepts a JSON export and counts invalid rows", () => {
    const { jobs, invalid } = parseImport(JSON.stringify({ jobs: [{ title: "ML Engineer", description: "PyTorch and MLflow experience required" }, { nope: 1 }] }));
    expect(jobs).toHaveLength(1);
    expect(invalid).toBe(1);
  });
  it("returns nothing for empty input", () => {
    expect(parseImport("   ")).toEqual({ jobs: [], invalid: 0 });
  });
});

describe("dedupe + filters", () => {
  const { jobs } = parseImport(PASTE);
  it("removes the same posting re-imported", () => {
    const out = dedupeJobs([...jobs, ...parseImport(PASTE).jobs]);
    expect(out.jobs).toHaveLength(2);
    expect(out.duplicates).toBe(2);
  });
  it("matches city aliases and roles", () => {
    expect(filterJobs(jobs, { location: "Bengaluru" }).jobs.map((j) => j.title)).toEqual(["Backend Developer"]);
    expect(filterJobs(jobs, { role: "data-analyst" }).jobs.map((j) => j.title)).toEqual(["Data Analyst"]);
    expect(filterJobs(jobs, { keywords: "kafka" }).filteredOut).toBe(1);
  });
});
