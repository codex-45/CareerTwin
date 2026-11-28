import { describe, expect, it } from "vitest";
import { addMarketEvidence, atsSimulate, buildTwin, gapReport, roadmapFor } from "./engine";
import {
  analyzeJobicyMarket,
  dynamicSkillsToDefs,
  extractSkillsFromJobicyJob,
  isInBaseCatalog,
  isJobicyCacheFresh,
  mergeDynamicCatalog,
  normalizeSkillId,
  normalizeSkillTerm,
  sanitizeDynamicCatalog,
  sanitizeJobicyState,
  type DynamicMarketSkill,
  type JobicyJobRecord,
} from "./marketSkills";
import { SKILLS, detectSkills, skillDef, withExtraSkills } from "./skills";
import type { TwinInputs } from "./types";

const job = (id: string, p: Partial<JobicyJobRecord>): JobicyJobRecord => ({
  id,
  title: "Software Engineer",
  description: "",
  company: `Company ${id}`,
  location: "Anywhere",
  jobType: ["Full-Time"],
  categories: ["Software Engineering"],
  tags: [],
  url: `https://jobicy.com/jobs/${id}`,
  hasDescription: true,
  ...p,
});

const dynSkill = (name: string, p: Partial<DynamicMarketSkill> = {}): DynamicMarketSkill => ({
  id: normalizeSkillId(name),
  name,
  cat: "Backend",
  aliases: [name.toLowerCase()],
  jobCount: 3,
  demandPercentage: 60,
  distinctCompanyCount: 3,
  associatedCategories: ["Software Engineering"],
  roles: ["backend"],
  source: "Jobicy",
  firstSeen: "2026-11-27T00:00:00.000Z",
  lastUpdated: "2026-11-27T00:00:00.000Z",
  approvalStatus: "Approved",
  ...p,
});

describe("normalization and false-positive prevention", () => {
  it("normalizes common skill aliases to canonical names", () => {
    expect(normalizeSkillId("Node.js")).toBe(normalizeSkillId("node js"));
    expect(normalizeSkillId("NodeJS")).toBe("nodejs");
    expect(normalizeSkillTerm("Python 3.12")).toBe("python");
    expect(isInBaseCatalog("JS")).toBe(true);
    expect(isInBaseCatalog("TS")).toBe(true);
    expect(isInBaseCatalog("Postgres")).toBe(true);
    expect(isInBaseCatalog("Amazon Web Services")).toBe(true);
    expect(isInBaseCatalog("Playwright")).toBe(false);
  });

  it("extracts JavaScript without matching Java, and guards Go against English verb false positives", () => {
    const ex1 = extractSkillsFromJobicyJob(
      job("1", {
        title: "Frontend Engineer",
        description:
          "Looking for JS, TS, React, CSS, Postgres, and Amazon Web Services. We go-to-market fast and go deep on UX.",
      }),
    );
    expect([...ex1.known]).toEqual(expect.arrayContaining(["JavaScript", "TypeScript", "React", "CSS", "PostgreSQL", "AWS"]));
    expect(ex1.known.has("Java")).toBe(false);
    expect(ex1.known.has("C")).toBe(false);
    expect(ex1.known.has("Go")).toBe(false);

    const ex2 = extractSkillsFromJobicyJob(
      job("2", {
        title: "Backend Engineer",
        description: "Build microservices in Go and Golang with Kafka.",
      }),
    );
    expect(ex2.known.has("Go")).toBe(true);
    expect(ex2.known.has("Kafka")).toBe(true);
  });
});

describe("analyzeJobicyMarket", () => {
  const sampleJobs: JobicyJobRecord[] = [
    job("10", {
      company: "Alpha Corp",
      categories: ["Software Engineering"],
      description: "Python Python Python, AWS, Docker, Kafka, and Playwright.",
    }),
    job("11", {
      company: "Beta Labs",
      categories: ["Software Engineering"],
      description: "Python, TypeScript, Next.js, Kafka, Playwright.",
    }),
    job("12", {
      company: "Alpha Corp",
      categories: ["Data Science & Analytics"],
      description: "Python, SQL, Snowflake, Generative AI.",
    }),
    job("13", {
      company: "Gamma AI",
      categories: ["Data Science & Analytics"],
      description: "Knowledge of TemporalCloud and writing clean code.",
    }),
    // Duplicate ID should be deduplicated
    job("10", {
      company: "Alpha Corp",
      description: "Python, AWS, Docker, Kafka",
    }),
  ];

  const report = analyzeJobicyMarket(sampleJobs, { now: "2026-11-27T12:00:00.000Z" });
  const row = (name: string) => report.rows.find((r) => r.name === name);

  it("deduplicates by ID and counts each skill once per posting", () => {
    expect(report.uniqueJobsAnalyzed).toBe(4);
    expect(report.duplicatesRemoved).toBe(1);
    expect(row("Python")).toMatchObject({
      rank: 1,
      jobCount: 3,
      demandPercentage: 75,
      distinctCompanyCount: 2, // Alpha Corp (2 jobs) + Beta Labs (1 job)
      origin: "existing",
      isHighDemand: true,
    });
  });

  it("compares against the 87 base skills and classifies new emerging skills as Not Yet Verified", () => {
    expect(row("Kafka")).toMatchObject({
      origin: "new",
      isEmerging: true,
      jobCount: 2,
      demandPercentage: 50,
      approvalStatus: "Market Demand – Not Yet Verified",
    });
    expect(row("Playwright")?.origin).toBe("new");
    expect(report.suggestions.map((s) => s.name)).toEqual(expect.arrayContaining(["Kafka", "Playwright"]));
    expect(report.suggestions.every((s) => s.approvalStatus === "Market Demand – Not Yet Verified")).toBe(true);
    // Single-posting unknown free-text term is kept in lowConfidenceTerms, not suggested
    expect(report.lowConfidenceTerms.some((t) => t.name === "TemporalCloud")).toBe(true);
    expect(report.suggestions.some((s) => s.name === "TemporalCloud")).toBe(false);
  });

  it("computes category breakdown and handles empty batches safely", () => {
    expect(report.byCategory.find((c) => c.category === "Software Engineering")?.jobCount).toBe(2);
    const empty = analyzeJobicyMarket([]);
    expect(empty).toMatchObject({ uniqueJobsAnalyzed: 0, newSkillsDiscovered: 0, rows: [] });
  });
});

describe("dynamic catalog merge, persistence validation, and engine integration", () => {
  it("never overwrites the 87 base skills and deduplicates dynamic skills", () => {
    const merged = mergeDynamicCatalog([], [dynSkill("Python"), dynSkill("ReactJS"), dynSkill("Kafka")]);
    expect(merged.map((m) => m.name)).toEqual(["Kafka"]);
    expect(SKILLS).toHaveLength(87);

    const updated = mergeDynamicCatalog(merged, [dynSkill("kafka", { aliases: ["apache kafka"], demandPercentage: 72 })]);
    expect(updated).toHaveLength(1);
    expect(updated[0].demandPercentage).toBe(72);
    expect(updated[0].aliases).toEqual(expect.arrayContaining(["kafka", "apache kafka"]));
  });

  it("recovers cleanly from corrupt localStorage state and validates cache TTL", () => {
    expect(sanitizeJobicyState("corrupt-string")).toMatchObject({ active: [], pending: [], loadError: expect.any(String) });
    const { catalog, dropped } = sanitizeDynamicCatalog([dynSkill("Kafka"), null, { name: "<script>" }]);
    expect(catalog).toHaveLength(1);
    expect(dropped).toBe(2);

    const cache = {
      queryKey: "engineering|||50",
      fetchedAt: new Date(Date.now() - 60_000).toISOString(),
      jobs: [],
      stats: { received: 0, invalid: 0, duplicates: 0, missingDescription: 0, pagesFetched: 1 },
    };
    expect(isJobicyCacheFresh(cache, { industry: "engineering", limit: 50 })).toBe(true);
    expect(isJobicyCacheFresh(cache, { industry: "data-science", limit: 50 })).toBe(false);
  });

  it("makes approved skills available to Twin, Gap, Roadmap, and ATS without altering existing proficiency", () => {
    const inputs: TwinInputs = {
      resumeText: "Aarav Patel\nSKILLS\nPython, SQL\nPROJECTS\nStream Pipeline | Python, PostgreSQL\n• Processed 5,000 events/sec",
      linkedinText: "",
      projectsText: "",
      certificationsText: "",
      skillsText: "",
      githubUser: "",
      targetRole: "backend",
    };

    const twin = buildTwin(inputs);
    const originalSkills = structuredClone(twin.technical);

    // Approve Kafka (NOT in user's resume) and Snowflake (NOT in user's resume)
    const approved = [dynSkill("Kafka", { roles: ["backend"], demandPercentage: 55 }), dynSkill("Snowflake", { roles: ["backend"], demandPercentage: 35 })];
    const defs = dynamicSkillsToDefs(approved);

    const { twin: updatedTwin, added } = addMarketEvidence(twin, inputs, undefined, defs);
    expect(added).toEqual([]);
    expect(updatedTwin.technical).toEqual(originalSkills);

    // Unmentioned skills are never marked as user-proven; existing skills untouched
    expect(detectSkills("Kafka").has("Kafka")).toBe(false);
    expect(skillDef("Kafka")).toBeUndefined();

    // Gap detector and Roadmap pick up approved market skills inside withExtraSkills / demand overlay
    const fullJd =
      "We are hiring a Backend Engineer to design and scale distributed microservices. " +
      "Required skills include Python, SQL, PostgreSQL, REST APIs, Docker, and Kafka for event-driven pipelines. " +
      "You will collaborate with product teams to build reliable backend services and maintain automated test suites.";
    const gap = withExtraSkills(defs, () => gapReport(updatedTwin, fullJd));
    expect(gap.items.find((i) => i.name === "Kafka")).toMatchObject({ status: "missing" });

    const roadmap = roadmapFor(
      updatedTwin,
      "backend",
      {},
      approved.map((a) => ({ name: a.name, share: a.demandPercentage, roles: a.roles })),
    );
    expect(roadmap.market.map((m) => [m.name, m.status])).toEqual([
      ["Kafka", "missing"],
      ["Snowflake", "missing"],
    ]);

    const ats = atsSimulate(updatedTwin);
    expect(ats.rows.length).toBeGreaterThan(0);
  });
});
