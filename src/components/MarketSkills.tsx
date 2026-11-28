"use client";

import clsx from "clsx";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Database,
  ExternalLink,
  Globe,
  Layers,
  Library,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import { Badge, Bar, Button, Card } from "@/components/ui";
import {
  analyzeJobicyMarket,
  isJobicyCacheFresh,
  JOBICY_ATTRIBUTION,
  JOBICY_CATEGORIES,
  JOBICY_LIMIT_OPTIONS,
  JOBICY_LOCATIONS,
  JOBICY_MOCK_FIXTURES,
  jobicyQueryKey,
  type DynamicMarketSkill,
  type JobicyCachedResult,
  type JobicyDemandRow,
  type JobicyFetchFilters,
  type JobicyJobRecord,
} from "@/lib/marketSkills";
import { useApp } from "@/lib/store";

type Phase = { step: string; pct: number } | null;
type TopView = 10 | 20 | "all";

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never");

function defaultCategoryForRole(role?: string): string {
  if (!role) return "engineering";
  if (["data-analyst", "data-scientist", "ml-engineer", "ai-engineer"].includes(role)) return "data-science";
  if (role === "cloud") return "admin";
  return "engineering";
}

export function MarketSkills({ defaultRole }: { defaultRole?: string }) {
  const { jobicy, setJobicyAnalysis, approveJobicySkills, rejectJobicySkills, removeJobicySkill, clearRejectedJobicySkills } = useApp();

  const [industry, setIndustry] = useState<string>(() => defaultCategoryForRole(defaultRole));
  const [geo, setGeo] = useState<string>("");
  const [tag, setTag] = useState<string>("");
  const [limit, setLimit] = useState<number>(50);
  const [phase, setPhase] = useState<Phase>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [topView, setTopView] = useState<TopView>(10);
  const busy = useRef(false);

  const analysis = jobicy.analysis;
  const selected = picked ?? new Set(jobicy.pending.map((p) => p.id));

  const runAnalysis = async (
    jobs: JobicyJobRecord[],
    stats: { received: number; duplicates: number; missingDescription: number },
    filters: JobicyFetchFilters,
    opts: { isMock: boolean; cache?: JobicyCachedResult; fromCache?: boolean },
  ) => {
    setPhase({ step: "Processing job descriptions…", pct: 35 });
    await new Promise((r) => setTimeout(r, 30));

    setPhase({ step: "Extracting skills locally…", pct: 58 });
    await new Promise((r) => setTimeout(r, 30));

    setPhase({ step: "Comparing against CareerTwin's 87 existing skills…", pct: 78 });
    const result = analyzeJobicyMarket(jobs, {
      approved: jobicy.active,
      filters,
      duplicatesRemoved: stats.duplicates,
      totalRetrieved: stats.received,
      isMock: opts.isMock,
    });

    setPhase({ step: "Updating market statistics…", pct: 95 });
    setJobicyAnalysis(result, opts.cache);
    setPicked(null);

    if (result.uniqueJobsAnalyzed === 0) {
      setNotice({
        tone: "info",
        text: "Jobicy returned 0 jobs matching these filters. Your existing skills and dynamic catalog were kept unchanged.",
      });
      return;
    }

    const parts: string[] = [];
    if (opts.isMock) parts.push("Loaded offline mock fixtures (NOT live Jobicy data).");
    else if (opts.fromCache) parts.push("Loaded cached Jobicy snapshot (use Force refresh for a live call).");
    else parts.push(`Fetched ${result.uniqueJobsAnalyzed} unique remote postings from Jobicy.`);

    if (result.duplicatesRemoved > 0) parts.push(`${result.duplicatesRemoved} duplicate${result.duplicatesRemoved === 1 ? "" : "s"} removed.`);
    if (result.jobsWithoutDescriptions > 0) parts.push(`${result.jobsWithoutDescriptions} lacked full descriptions.`);
    if (result.totalDistinctSkills === 0) parts.push("No recognizable skills were detected in these postings.");
    else if (result.newSkillsDiscovered === 0) parts.push("No new skills discovered outside your active catalog.");
    else parts.push(`${result.newSkillsDiscovered} new skill${result.newSkillsDiscovered === 1 ? "" : "s"} awaiting your review.`);

    setNotice({ tone: "success", text: parts.join(" ") });
  };

  const fetchFromJobicy = async (forceRefresh = false) => {
    if (busy.current) return;
    setError(null);
    setNotice(null);

    const filters: JobicyFetchFilters = {
      industry: industry || undefined,
      geo: geo || undefined,
      tag: tag.trim() || undefined,
      limit,
    };

    if (!forceRefresh && isJobicyCacheFresh(jobicy.cache, filters)) {
      busy.current = true;
      try {
        await runAnalysis(jobicy.cache!.jobs, jobicy.cache!.stats, filters, {
          isMock: false,
          cache: jobicy.cache,
          fromCache: true,
        });
      } finally {
        setPhase(null);
        busy.current = false;
      }
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("You appear to be offline. Live Jobicy fetching requires an internet connection. Your previous catalog and market data remain intact, or you can load offline mock fixtures for testing.");
      return;
    }

    busy.current = true;
    try {
      setPhase({ step: "Fetching job postings from Jobicy…", pct: 15 });
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25_000);
      let res: Response;
      try {
        res = await fetch("/api/jobicy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filters, refresh: forceRefresh }),
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      const data = (await res.json().catch(() => ({}))) as {
        jobs?: JobicyJobRecord[];
        stats?: { received: number; invalid: number; duplicates: number; missingDescription: number; pagesFetched: number };
        error?: string;
        cached?: boolean;
      };

      if (!res.ok || !Array.isArray(data.jobs)) {
        throw new Error(data.error ?? `Jobicy request failed (HTTP ${res.status}).`);
      }

      const stats = data.stats ?? {
        received: data.jobs.length,
        invalid: 0,
        duplicates: 0,
        missingDescription: 0,
        pagesFetched: 1,
      };
      const cacheEntry: JobicyCachedResult = {
        queryKey: jobicyQueryKey(filters),
        fetchedAt: new Date().toISOString(),
        jobs: data.jobs,
        stats,
      };

      await runAnalysis(data.jobs, stats, filters, {
        isMock: false,
        cache: cacheEntry,
        fromCache: Boolean(data.cached),
      });
    } catch (e) {
      const err = e as Error;
      setError(
        err.name === "AbortError"
          ? "Jobicy request timed out. Your existing skills and previously cached market data were preserved."
          : `${err.message} Your existing skills and previously cached market data were preserved.`,
      );
    } finally {
      setPhase(null);
      busy.current = false;
    }
  };

  const loadMockFixture = async () => {
    if (busy.current) return;
    setError(null);
    setNotice(null);
    busy.current = true;
    try {
      setPhase({ step: "Loading offline mock fixtures…", pct: 20 });
      await runAnalysis(
        JOBICY_MOCK_FIXTURES,
        { received: JOBICY_MOCK_FIXTURES.length, duplicates: 0, missingDescription: 0 },
        { industry: industry || undefined, geo: geo || undefined, limit: JOBICY_MOCK_FIXTURES.length },
        { isMock: true },
      );
    } finally {
      setPhase(null);
      busy.current = false;
    }
  };

  const handleApproveIds = (ids: string[]) => {
    if (!ids.length) return;
    const addedToTwin = approveJobicySkills(ids);
    setPicked(null);
    setNotice({
      tone: "success",
      text:
        `Approved ${ids.length} skill${ids.length === 1 ? "" : "s"} into CareerTwin's dynamic catalog.` +
        (addedToTwin.length
          ? ` Found in your own resume/GitHub: ${addedToTwin.join(", ")} (existing skill scores unchanged).`
          : " User proficiency was not modified — market skills remain separate from proven user skills."),
    });
  };

  const handleRejectIds = (ids: string[]) => {
    if (!ids.length) return;
    rejectJobicySkills(ids);
    setPicked(null);
    setNotice({
      tone: "info",
      text: `Rejected ${ids.length} skill${ids.length === 1 ? "" : "s"} from the review queue.`,
    });
  };

  const rows = analysis?.rows ?? [];
  const visibleRows = topView === "all" ? rows : rows.slice(0, topView);
  const chartRows = rows.slice(0, topView === 10 ? 10 : 20);

  return (
    <div id="jobicy-market" className="space-y-5">
      {/* Control Card */}
      <Card
        title={
          <span className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-cyan-300" /> Dynamic Market Skills Updater (Jobicy Remote API)
          </span>
        }
        action={<span className="text-xs text-slate-400">Last updated: {fmtDate(jobicy.updatedAt)}</span>}
      >
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <select
            className="input"
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            aria-label="Jobicy job category"
            disabled={!!phase}
          >
            {JOBICY_CATEGORIES.map((c) => (
              <option key={c.slug || "all"} value={c.slug}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            className="input"
            value={geo}
            onChange={(e) => setGeo(e.target.value)}
            aria-label="Jobicy location filter"
            disabled={!!phase}
          >
            {JOBICY_LOCATIONS.map((l) => (
              <option key={l.slug || "any"} value={l.slug}>
                {l.label}
              </option>
            ))}
          </select>

          <input
            className="input"
            placeholder="Keyword tag (e.g. python, react)"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            aria-label="Keyword tag filter"
            disabled={!!phase}
          />

          <select
            className="input"
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            aria-label="Number of jobs to analyze"
            disabled={!!phase}
          >
            {JOBICY_LIMIT_OPTIONS.map((n) => (
              <option key={n} value={n}>
                Analyze up to {n} jobs
              </option>
            ))}
          </select>

          <Button onClick={() => fetchFromJobicy(false)} loading={!!phase} disabled={!!phase}>
            <RefreshCw className={clsx("h-4 w-4", phase && "hidden")} /> Update Skills from Jobicy
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fetchFromJobicy(true)}
              disabled={!!phase}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" /> Force live refresh
            </button>
            <button
              type="button"
              onClick={loadMockFixture}
              disabled={!!phase}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/20 px-2.5 py-1 text-amber-200/90 transition hover:bg-amber-500/10 disabled:opacity-40"
            >
              <Database className="h-3 w-3" /> Load offline mock fixture
            </button>
          </div>
          <div>
            Source:{" "}
            <a
              href={JOBICY_ATTRIBUTION.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-cyan-300 hover:underline"
            >
              Jobicy Public Remote Jobs API <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 text-xs leading-relaxed text-slate-400">
          <strong className="text-slate-300">Scope &amp; attribution:</strong> {JOBICY_ATTRIBUTION.notice} Skill extraction runs 100% locally in TypeScript without sending job data to external LLMs.
        </div>

        {phase && (
          <div className="mt-4" role="status" aria-live="polite">
            <div className="mb-1 flex justify-between text-xs text-slate-300">
              <span>{phase.step}</span>
              <span>{phase.pct}%</span>
            </div>
            <Bar value={phase.pct} />
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-100" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {jobicy.loadError && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{jobicy.loadError}</span>
          </div>
        )}

        {notice && (
          <div
            className={clsx(
              "mt-4 flex items-start gap-2 rounded-xl border p-3 text-xs",
              notice.tone === "success"
                ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-100"
                : "border-white/10 bg-white/[0.03] text-slate-300",
            )}
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice.text}</span>
          </div>
        )}
      </Card>

      {/* Summary after fetching */}
      {analysis && (
        <Card
          title="Jobicy Market Analysis Summary"
          action={
            <div className="flex items-center gap-2">
              {analysis.isMock ? (
                <Badge tone="amber">MOCK FIXTURE DATA (NOT FROM JOBICY)</Badge>
              ) : (
                <Badge tone="cyan">Source: Jobicy Remote Feed</Badge>
              )}
              <span className="text-xs text-slate-400">{fmtDate(analysis.at)}</span>
            </div>
          }
        >
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Total jobs retrieved" value={analysis.totalJobsRetrieved} />
            <Stat label="Unique jobs analyzed" value={analysis.uniqueJobsAnalyzed} />
            <Stat label="Distinct skills found" value={analysis.totalDistinctSkills} />
            <Stat label="Existing skills matched" value={analysis.existingSkillsMatched} />
            <Stat label="New skills discovered" value={analysis.newSkillsDiscovered} />
            <Stat label="Awaiting approval" value={jobicy.pending.length} />
          </div>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
            <span>Duplicates removed: {analysis.duplicatesRemoved}</span>
            <span>Category: {JOBICY_CATEGORIES.find((c) => c.slug === (analysis.filters.industry ?? ""))?.label ?? analysis.filters.industry}</span>
            <span>Location: {JOBICY_LOCATIONS.find((l) => l.slug === (analysis.filters.geo ?? ""))?.label ?? analysis.filters.geo}</span>
            {analysis.filters.tag && <span>Tag: “{analysis.filters.tag}”</span>}
          </div>

          {analysis.softSkills.length > 0 && (
            <div className="mt-3 text-xs text-slate-400">
              <span className="text-slate-300">Professional / soft skills requested:</span>{" "}
              {analysis.softSkills.map((s) => `${s.name} (${s.demandPercentage}%)`).join(", ")}
            </div>
          )}
        </Card>
      )}

      {/* Skill Approval Workflow */}
      {analysis && (
        <Card
          title={
            <span className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-300" /> Review &amp; Approve Newly Discovered Skills
            </span>
          }
          action={
            <Badge tone="amber">Market Demand – Not Yet Verified</Badge>
          }
        >
          {jobicy.pending.length > 0 ? (
            <>
              <p className="mb-3 text-xs leading-relaxed text-slate-400">
                These skills appeared in multiple analyzed postings (or in our market taxonomy) and are not part of CareerTwin&apos;s original 87 skills. Approving adds them to your dynamic market catalog for Roadmap, Gap Detector, and ATS matching — <strong className="text-slate-300">without</strong> marking them as skills you possess.
              </p>

              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Button onClick={() => handleApproveIds([...selected])} disabled={!selected.size}>
                  <CheckCircle2 className="h-4 w-4" /> Approve selected ({selected.size})
                </Button>
                <Button
                  variant="outline"
                  onClick={() => handleApproveIds(jobicy.pending.map((p) => p.id))}
                >
                  Approve all ({jobicy.pending.length})
                </Button>
                <Button variant="ghost" onClick={() => handleRejectIds([...selected])} disabled={!selected.size}>
                  Reject selected
                </Button>
                <button
                  type="button"
                  onClick={() => setPicked(selected.size === jobicy.pending.length ? new Set() : new Set(jobicy.pending.map((p) => p.id)))}
                  className="ml-auto text-xs text-violet-300 hover:underline"
                >
                  {selected.size === jobicy.pending.length ? "Deselect all" : "Select all"}
                </button>
              </div>

              <div className="grid gap-2.5 md:grid-cols-2">
                {jobicy.pending.map((skill) => (
                  <PendingSkillCard
                    key={skill.id}
                    skill={skill}
                    checked={selected.has(skill.id)}
                    onToggle={(checked) => {
                      const next = new Set(selected);
                      if (checked) next.add(skill.id);
                      else next.delete(skill.id);
                      setPicked(next);
                    }}
                    onApprove={() => handleApproveIds([skill.id])}
                    onReject={() => handleRejectIds([skill.id])}
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-400">
              No newly discovered skills awaiting approval right now.
              {jobicy.rejectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={clearRejectedJobicySkills}
                  className="ml-2 text-xs text-violet-300 hover:underline"
                >
                  Reset {jobicy.rejectedIds.length} rejected skill{jobicy.rejectedIds.length === 1 ? "" : "s"}
                </button>
              )}
            </p>
          )}

          {analysis.lowConfidenceTerms.length > 0 && (
            <p className="mt-3 text-[11px] text-slate-500">
              Single-posting candidates (seen in only 1 posting, held back from approval):{" "}
              {analysis.lowConfidenceTerms
                .slice(0, 15)
                .map((t) => t.name)
                .join(", ")}
              {analysis.lowConfidenceTerms.length > 15 ? "…" : ""}
            </p>
          )}
        </Card>
      )}

      {/* Active Dynamic Catalog */}
      {jobicy.active.length > 0 && (
        <Card
          title={
            <span className="flex items-center gap-2">
              <Library className="h-4 w-4 text-cyan-300" /> Active Dynamic Skill Catalog (87 base + {jobicy.active.length} approved market skills)
            </span>
          }
        >
          <p className="mb-3 text-xs text-slate-400">
            Persisted in browser localStorage. Available to Career Roadmap, JD Gap Detector, Digital Twin evidence matching, and ATS Simulator without altering the original 87-skill catalog or inflating user proficiency.
          </p>
          <div className="flex flex-wrap gap-2">
            {jobicy.active.map((a) => (
              <span
                key={a.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100 ring-1 ring-cyan-400/25"
                title={`Category: ${a.cat} · Source: ${a.source} · Demand: ${a.demandPercentage}% (${a.jobCount} jobs) · Updated: ${fmtDate(a.lastUpdated)}`}
              >
                <span className="font-medium">{a.name}</span>
                <span className="text-cyan-300/80">{a.demandPercentage}%</span>
                <span className="text-[10px] text-slate-400">· {a.source}</span>
                <button
                  type="button"
                  aria-label={`Remove ${a.name}`}
                  onClick={() => removeJobicySkill(a.id)}
                  className="text-slate-400 hover:text-rose-300"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </Card>
      )}

      {/* Current Market Skill Demand Dashboard */}
      {analysis && rows.length > 0 && (
        <Card
          title={
            <span className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-violet-300" /> Current Market Skill Demand
            </span>
          }
          action={
            <div className="flex items-center gap-1.5 text-xs">
              {([10, 20, "all"] as const).map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  onClick={() => setTopView(v)}
                  className={clsx(
                    "rounded-lg px-2.5 py-1 ring-1 transition",
                    topView === v
                      ? "bg-violet-500/20 text-violet-100 ring-violet-400/40"
                      : "text-slate-400 ring-white/10 hover:bg-white/5",
                  )}
                >
                  {v === "all" ? `All (${rows.length})` : `Top ${v}`}
                </button>
              ))}
            </div>
          }
        >
          <p className="mb-4 text-xs text-slate-400">
            Based on <strong className="text-slate-200">{analysis.uniqueJobsAnalyzed}</strong> unique remote postings
            {analysis.isMock ? " (mock fixture data)" : " from Jobicy's recent 7-day remote dataset"} · Updated {fmtDate(analysis.at)}. These figures reflect this Jobicy remote-job sample, not the entire employment market, and single-snapshot counts do not imply historical trend direction.
          </p>

          {/* Horizontal Demand Chart */}
          <div className="mb-6 rounded-xl border border-white/10 bg-black/20 p-4">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Horizontal Demand Chart (Top {chartRows.length})
            </div>
            <div className="space-y-2">
              {chartRows.map((r) => (
                <div key={r.id} className="grid grid-cols-[140px_1fr_56px] items-center gap-3 text-xs">
                  <div className="flex items-center gap-1.5 truncate text-slate-200" title={r.name}>
                    <span className={clsx("h-2 w-2 shrink-0 rounded-full", r.origin === "new" ? "bg-violet-400" : r.origin === "approved-market" ? "bg-cyan-400" : "bg-emerald-400")} />
                    <span className="truncate">{r.name}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className={clsx(
                        "h-full rounded-full transition-all duration-500",
                        r.origin === "new" ? "bg-violet-400" : r.origin === "approved-market" ? "bg-cyan-400" : "bg-emerald-400",
                      )}
                      style={{ width: `${Math.max(2, Math.min(100, r.demandPercentage))}%` }}
                    />
                  </div>
                  <div className="text-right font-mono tabular-nums text-slate-300">{r.demandPercentage}%</div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-400" /> Existing (87-skill catalog)</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-cyan-400" /> Approved market skill</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-violet-400" /> Newly discovered</span>
            </div>
          </div>

          {/* Ranked Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Rank</th>
                  <th className="py-2 pr-3">Skill</th>
                  <th className="py-2 pr-3 text-right">Jobs mentioning skill</th>
                  <th className="w-1/4 py-2 pr-3">Demand</th>
                  <th className="py-2 pr-3 text-right">Companies</th>
                  <th className="py-2">Classification</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r) => (
                  <tr key={r.id} className="border-t border-white/5">
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-400">{r.rank}</td>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-white">{r.name}</div>
                      <div className="text-[11px] text-slate-500">{r.cat}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-slate-300">{r.jobCount}</td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <Bar value={r.demandPercentage} />
                        </div>
                        <span className="w-12 text-right font-mono text-xs tabular-nums text-slate-300">{r.demandPercentage}%</span>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-slate-400">{r.distinctCompanyCount}</td>
                    <td className="py-2.5">
                      <DemandSignals row={r} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Skills by Job Category */}
          {analysis.byCategory.length > 0 && (
            <div className="mt-6">
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Layers className="h-3.5 w-3.5 text-cyan-300" /> Skills by Jobicy Category
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                {analysis.byCategory.slice(0, 6).map((catGroup) => (
                  <div key={catGroup.category} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <div className="text-sm font-medium text-white">{catGroup.category}</div>
                    <div className="mb-1.5 text-[11px] text-slate-500">
                      {catGroup.jobCount} posting{catGroup.jobCount === 1 ? "" : "s"}
                    </div>
                    <div className="text-xs text-slate-300">
                      {catGroup.topSkills.map((s) => `${s.name} (${s.demandPercentage}%)`).join(" · ") || "No skills extracted"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Traceable Jobicy Postings */}
          <details className="mt-5 text-xs text-slate-400">
            <summary className="cursor-pointer text-slate-300 hover:text-white">
              View {analysis.jobs.length} analyzed Jobicy posting{analysis.jobs.length === 1 ? "" : "s"} &amp; source links
            </summary>
            <ul className="mt-3 space-y-2">
              {analysis.jobs.map((j) => (
                <li key={j.id} className="rounded-lg border border-white/5 bg-black/20 p-2.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-slate-200">{j.title}</span>
                    {j.company && <span className="text-slate-400">· {j.company}</span>}
                    {j.location && <span className="text-slate-500">· {j.location}</span>}
                    {j.categories[0] && <Badge tone="slate">{j.categories[0]}</Badge>}
                    {j.url && (
                      <a
                        href={j.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ml-auto inline-flex items-center gap-1 text-cyan-300 hover:underline"
                      >
                        Jobicy listing <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Extracted skills: {j.skills.join(", ") || "no recognizable skills"}
                  </div>
                </li>
              ))}
            </ul>
          </details>
        </Card>
      )}
    </div>
  );
}

function PendingSkillCard({
  skill,
  checked,
  onToggle,
  onApprove,
  onReject,
}: {
  skill: DynamicMarketSkill;
  checked: boolean;
  onToggle: (v: boolean) => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="flex items-start justify-between gap-2">
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            className="mt-1"
            checked={checked}
            onChange={(e) => onToggle(e.target.checked)}
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-white">{skill.name}</span>
              <Badge tone="slate">{skill.cat}</Badge>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
              <span>{skill.jobCount} job{skill.jobCount === 1 ? "" : "s"} ({skill.demandPercentage}%)</span>
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3 w-3" /> {skill.distinctCompanyCount} compan{skill.distinctCompanyCount === 1 ? "y" : "ies"}
              </span>
            </div>
            {skill.associatedCategories.length > 0 && (
              <div className="mt-1 text-[11px] text-slate-500">
                Categories: {skill.associatedCategories.slice(0, 3).join(", ")}
              </div>
            )}
          </div>
        </label>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onApprove}
            title={`Approve ${skill.name}`}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-200 hover:bg-emerald-500/20"
          >
            <Check className="h-3 w-3" /> Approve
          </button>
          <button
            type="button"
            onClick={onReject}
            title={`Reject ${skill.name}`}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-xs text-slate-400 hover:border-rose-400/30 hover:text-rose-200"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="text-2xl font-semibold tabular-nums text-white">{value}</div>
      <div className="text-xs text-slate-400">{label}</div>
    </div>
  );
}

function DemandSignals({ row }: { row: JobicyDemandRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      {row.origin === "existing" && <Badge tone="green">Existing (87)</Badge>}
      {row.origin === "approved-market" && <Badge tone="cyan">Approved Market</Badge>}
      {row.origin === "new" && <Badge tone="violet">New · Not Yet Verified</Badge>}
      {row.isHighDemand && <Badge tone="amber">High demand</Badge>}
      {row.isEmerging && <Badge tone="violet">Emerging</Badge>}
    </div>
  );
}
