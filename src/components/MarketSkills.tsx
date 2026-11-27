"use client";

import clsx from "clsx";
import { AlertTriangle, CheckCircle2, ExternalLink, FileUp, Flame, Library, RefreshCw, TrendingUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge, Bar, Button, Card } from "@/components/ui";
import type { JobFilters, JobPosting, JobSource } from "@/lib/jobs";
import { ROLE_OPTIONS, analyzeMarket, type MarketRow } from "@/lib/market";
import { ROLE_BY_ID } from "@/lib/roles";
import { useApp } from "@/lib/store";

type Mode = "feed" | "import" | "demo";
type Phase = { step: string; pct: number } | null;

const SOURCE_LABEL: Record<JobSource, string> = { "naukri-feed": "Naukri (authorised feed)", "naukri-import": "Naukri postings you imported", demo: "Demo data (not from Naukri)" };

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never");

export function MarketSkills({ defaultRole }: { defaultRole?: string }) {
  const { market, setMarketReport, approveMarketSkills, dismissMarketSkills, removeMarketSkill } = useApp();
  const [feed, setFeed] = useState<{ feedConfigured: boolean; policy: string } | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [role, setRole] = useState(defaultRole ?? "");
  const [location, setLocation] = useState("");
  const [keywords, setKeywords] = useState("");
  const [paste, setPaste] = useState("");
  const [phase, setPhase] = useState<Phase>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [showAll, setShowAll] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    fetch("/api/jobs")
      .then((r) => r.json())
      .then(setFeed)
      .catch(() => setFeed({ feedConfigured: false, policy: "The CareerTwin server could not be reached." }));
  }, []);

  const activeMode: Mode = mode ?? (feed?.feedConfigured ? "feed" : "import");
  const report = market.report;
  const selected = picked ?? new Set(market.pending.map((p) => p.key));

  const run = async () => {
    if (busy.current) return;
    setError(null);
    setNotice(null);
    if (activeMode === "feed" && typeof navigator !== "undefined" && !navigator.onLine) {
      setError("You're offline. Live fetching needs internet; you can still import postings you saved earlier.");
      return;
    }
    if (activeMode === "import" && !paste.trim()) {
      setError("Paste one or more Naukri postings (or load a .txt / .json export) first.");
      return;
    }
    busy.current = true;
    const filters: JobFilters = { role: role || undefined, location: location.trim() || undefined, keywords: keywords.trim() || undefined };
    try {
      setPhase({ step: activeMode === "feed" ? "Fetching postings from the authorised Naukri feed…" : activeMode === "import" ? "Reading and cleaning your imported postings…" : "Loading demo postings…", pct: 15 });
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      let res: Response;
      try {
        res = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: activeMode, filters, text: activeMode === "import" ? paste : undefined }), signal: ctrl.signal });
      } finally {
        clearTimeout(timer);
      }
      const data = (await res.json().catch(() => ({}))) as { jobs?: JobPosting[]; source?: JobSource; error?: string; stats?: { received: number; invalid: number; duplicates: number; filteredOut: number } };
      if (!res.ok || !Array.isArray(data.jobs)) throw new Error(data.error ?? `Job request failed (${res.status}).`);

      setPhase({ step: `Extracting skills from ${data.jobs.length} posting${data.jobs.length === 1 ? "" : "s"} locally…`, pct: 55 });
      await new Promise((r) => setTimeout(r, 30));
      const r = analyzeMarket(data.jobs, { active: market.active, filters, source: data.source ?? "naukri-import" });
      r.duplicatesRemoved += data.stats?.duplicates ?? 0;

      setPhase({ step: "Updating your local skill library…", pct: 90 });
      setMarketReport(r);
      setPicked(null);
      const notes: string[] = [];
      if (data.stats?.invalid) notes.push(`${data.stats.invalid} posting${data.stats.invalid === 1 ? " was" : "s were"} skipped as unreadable.`);
      if (r.duplicatesRemoved) notes.push(`${r.duplicatesRemoved} duplicate${r.duplicatesRemoved === 1 ? "" : "s"} removed.`);
      if (data.stats?.filteredOut) notes.push(`${data.stats.filteredOut} posting${data.stats.filteredOut === 1 ? "" : "s"} didn't match your filters.`);
      if (r.jobsWithoutSkills) notes.push(`${r.jobsWithoutSkills} posting${r.jobsWithoutSkills === 1 ? " had" : "s had"} no recognisable skills.`);
      if (!r.newDiscovered) notes.push("No new skills discovered — your library already covers these postings.");
      setNotice(notes.join(" ") || null);
    } catch (e) {
      const err = e as Error;
      setError(err.name === "AbortError" ? "The request timed out. Your skill library was not changed." : `${err.message} Your skill library was not changed.`);
    } finally {
      setPhase(null);
      busy.current = false;
    }
  };

  const loadFile = async (f?: File) => {
    if (!f) return;
    if (f.size > 600_000) {
      setError("That file is larger than 600 KB. Split it into smaller batches.");
      return;
    }
    setPaste(await f.text());
    setMode("import");
  };

  const approve = () => {
    const added = approveMarketSkills([...selected]);
    setPicked(null);
    setNotice(
      `Added ${selected.size} skill${selected.size === 1 ? "" : "s"} to your library as market-demand recommendations.` +
        (added.length ? ` Your own resume/GitHub mentions ${added.join(", ")}, so ${added.length === 1 ? "it now appears" : "they now appear"} in your twin with that evidence.` : " None are marked as skills you have."),
    );
  };

  const rows = report?.rows.filter((r) => r.confidence === "high") ?? [];
  const lowConf = report?.rows.filter((r) => r.confidence === "low") ?? [];

  return (
    <div className="space-y-5">
      <Card
        title={
          <span className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-violet-300" /> Market skills from Naukri
          </span>
        }
        action={<span className="text-xs text-slate-400">Last updated: {fmt(market.updatedAt)}</span>}
      >
        <div className="grid gap-3 md:grid-cols-4">
          <select className="input" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Target role">
            <option value="">Any role</option>
            {ROLE_OPTIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          <input className="input" placeholder="Location, e.g. Bengaluru" value={location} onChange={(e) => setLocation(e.target.value)} aria-label="Location" />
          <input className="input" placeholder="Keywords (optional)" value={keywords} onChange={(e) => setKeywords(e.target.value)} aria-label="Keywords" />
          <Button onClick={run} loading={!!phase} disabled={!!phase}>
            <RefreshCw className={clsx("h-4 w-4", phase && "hidden")} /> Update Skills from Naukri
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Source:</span>
          {(
            [
              ["feed", "Authorised feed", !feed?.feedConfigured],
              ["import", "Paste / import Naukri postings", false],
              ["demo", "Demo data", false],
            ] as const
          ).map(([m, label, disabled]) => (
            <button
              key={m}
              disabled={disabled || !!phase}
              onClick={() => setMode(m)}
              title={disabled ? "No authorised Naukri feed is configured on this server (NAUKRI_FEED_URL)." : undefined}
              className={clsx("rounded-full px-3 py-1 ring-1 transition disabled:cursor-not-allowed disabled:opacity-40", activeMode === m ? "bg-violet-500/20 text-violet-100 ring-violet-400/40" : "text-slate-300 ring-white/10 hover:bg-white/5")}
            >
              {label}
            </button>
          ))}
        </div>

        {feed && !feed.feedConfigured && activeMode !== "demo" && <p className="mt-3 text-xs leading-relaxed text-slate-400">{feed.policy}</p>}

        {activeMode === "import" && (
          <div className="mt-3 space-y-2">
            <textarea
              className="input h-40 font-mono text-xs"
              placeholder={"Paste postings copied from naukri.com. Separate postings with a line of ---\n\nJob Title: Backend Developer\nCompany: …\nLocation: Bengaluru\nExperience: 0-2 Yrs\nKey Skills: Java, Spring Boot, Kafka\n<job description>\n---\n…"}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
            />
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-violet-300 hover:text-violet-200">
              <FileUp className="h-3.5 w-3.5" /> Load a .txt or .json export
              <input type="file" accept=".txt,.json,text/plain,application/json" className="hidden" onChange={(e) => loadFile(e.target.files?.[0])} />
            </label>
          </div>
        )}

        {phase && (
          <div className="mt-4" role="status" aria-live="polite">
            <div className="mb-1 text-xs text-slate-300">{phase.step}</div>
            <Bar value={phase.pct} />
          </div>
        )}
        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        )}
        {market.loadError && <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100">{market.loadError}</div>}
        {notice && <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-slate-300">{notice}</div>}
      </Card>

      {report && (
        <>
          <Card
            title="Update summary"
            action={
              <Badge tone={report.demo ? "amber" : "cyan"}>
                {report.demo ? "DEMO DATA" : "Source"}: {SOURCE_LABEL[report.source]}
              </Badge>
            }
          >
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Jobs analysed" value={report.jobsAnalyzed} />
              <Stat label="Existing skills matched" value={report.existingMatched} />
              <Stat label="New skills discovered" value={report.newDiscovered} />
              <Stat label="Duplicates removed" value={report.duplicatesRemoved} />
            </div>
            <div className="mt-4 text-xs text-slate-400">
              Filters: {report.filters.role ? ROLE_BY_ID.get(report.filters.role)?.title : "any role"} · {report.filters.location ?? "any location"}
              {report.filters.keywords ? ` · “${report.filters.keywords}”` : ""} · analysed {fmt(report.at)}
            </div>
            <div className="mt-4">
              <div className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">Top 10 most demanded</div>
              <div className="flex flex-wrap gap-2">
                {rows.slice(0, 10).map((r) => (
                  <Badge key={r.key} tone={r.kind === "new" ? "violet" : "slate"}>
                    {r.name} · {r.share}%
                  </Badge>
                ))}
              </div>
            </div>
            {report.soft.length > 0 && (
              <div className="mt-4 text-xs text-slate-400">
                Soft skills asked for: {report.soft.map((s) => `${s.name} (${s.share}%)`).join(", ")}
              </div>
            )}
          </Card>

          <Card
            title={
              <span className="flex items-center gap-2">
                <Library className="h-4 w-4 text-violet-300" /> Review new skills before adding them
              </span>
            }
          >
            {market.pending.length ? (
              <>
                <p className="mb-3 text-xs text-slate-400">
                  These appeared in the postings but are not in CareerTwin&apos;s 87-skill base catalog. Adding them lets the engine recognise them in resumes and job descriptions. They are recorded as market demand, not as skills you have.
                </p>
                <div className="grid gap-2 md:grid-cols-2">
                  {market.pending.map((p) => (
                    <label key={p.key} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selected.has(p.key)}
                          onChange={(e) => {
                            const next = new Set(selected);
                            if (e.target.checked) next.add(p.key);
                            else next.delete(p.key);
                            setPicked(next);
                          }}
                        />
                        <span className="text-white">{p.name}</span>
                        <span className="text-[11px] text-slate-500">{p.cat}</span>
                      </span>
                      <span className="text-xs text-slate-400">
                        {p.jobs} job{p.jobs === 1 ? "" : "s"} · {p.share}%
                      </span>
                    </label>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <Button onClick={approve} disabled={!selected.size}>
                    <CheckCircle2 className="h-4 w-4" /> Add {selected.size} to library
                  </Button>
                  <Button variant="ghost" onClick={() => {
                      dismissMarketSkills([...selected]);
                      setPicked(null);
                    }} disabled={!selected.size}>
                    Dismiss selected
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-400">Nothing waiting for review.</p>
            )}
            {lowConf.length > 0 && (
              <p className="mt-3 text-[11px] text-slate-500">
                Seen in only one posting, so not suggested yet: {lowConf.slice(0, 15).map((r) => r.name).join(", ")}
                {lowConf.length > 15 ? "…" : ""}
              </p>
            )}
          </Card>
        </>
      )}

      {market.active.length > 0 && (
        <Card title={`Your market-skill library (${market.active.length} added on top of 87 base skills)`}>
          <div className="flex flex-wrap gap-2">
            {market.active.map((a) => (
              <span key={a.key} className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-xs text-slate-200 ring-1 ring-white/10" title={`Source: ${SOURCE_LABEL[a.source]} · first seen ${fmt(a.firstSeen)} · updated ${fmt(a.lastUpdated)}`}>
                {a.name}
                <span className="text-slate-500">{a.share}%</span>
                {a.source === "demo" && <span className="text-amber-300">demo</span>}
                <button aria-label={`Remove ${a.name}`} onClick={() => removeMarketSkill(a.key)} className="text-slate-500 hover:text-rose-300">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </Card>
      )}

      {report && rows.length > 0 && (
        <Card
          title={
            <span className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-violet-300" /> Current Market Skill Demand
            </span>
          }
          action={<span className="text-xs text-slate-400">{report.jobsAnalyzed} postings{report.demo ? " · demo data" : ""}</span>}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Skill</th>
                  <th className="py-2 pr-3 text-right">Jobs requiring it</th>
                  <th className="w-1/3 py-2 pr-3">Demand</th>
                  <th className="py-2">Signal</th>
                </tr>
              </thead>
              <tbody>
                {(showAll ? rows : rows.slice(0, 20)).map((r) => (
                  <tr key={r.key} className="border-t border-white/5">
                    <td className="py-2 pr-3 text-white">{r.name}</td>
                    <td className="py-2 pr-3 text-right tabular-nums text-slate-300">{r.jobs}</td>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <Bar value={r.share} />
                        </div>
                        <span className="w-10 text-right text-xs tabular-nums text-slate-400">{r.share}%</span>
                      </div>
                    </td>
                    <td className="py-2">
                      <Signals row={r} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 20 && (
            <button className="mt-3 text-xs text-violet-300" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show top 20" : `Show all ${rows.length} skills`}
            </button>
          )}
          {report.lowDemand.length > 0 && (
            <p className="mt-4 text-xs text-slate-400">
              <span className="text-slate-300">Low demand in these postings{report.filters.role ? ` for ${ROLE_BY_ID.get(report.filters.role)?.title}` : ""}:</span> {report.lowDemand.map((l) => `${l.name} (${l.share}%)`).join(", ")}
            </p>
          )}
          {report.byRole.length > 1 && (
            <div className="mt-5 grid gap-3 md:grid-cols-3">
              {report.byRole.slice(0, 6).map((g) => (
                <div key={g.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="text-sm font-medium text-white">{g.title}</div>
                  <div className="mb-1 text-[11px] text-slate-500">
                    {g.jobs} posting{g.jobs === 1 ? "" : "s"}
                  </div>
                  <div className="text-xs text-slate-300">{g.top.map((t) => `${t.name} ${t.share}%`).join(" · ")}</div>
                </div>
              ))}
            </div>
          )}
          <details className="mt-5 text-xs text-slate-400">
            <summary className="cursor-pointer text-slate-300">Postings analysed ({report.jobs.length})</summary>
            <ul className="mt-2 space-y-1.5">
              {report.jobs.map((j) => (
                <li key={j.id}>
                  <span className="text-slate-200">{j.title}</span>
                  {j.company && ` · ${j.company}`}
                  {j.location && ` · ${j.location}`}
                  {j.experience && ` · ${j.experience}`}
                  {j.url && (
                    <a href={j.url} target="_blank" rel="noopener noreferrer nofollow" className="ml-1 inline-flex items-center gap-0.5 text-violet-300">
                      view <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <div className="text-[11px] text-slate-500">{j.skills.join(", ") || "no recognisable skills"}</div>
                </li>
              ))}
            </ul>
          </details>
        </Card>
      )}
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

function Signals({ row }: { row: MarketRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      {row.kind === "new" && <Badge tone="violet">New</Badge>}
      {row.kind === "market" && <Badge tone="cyan">In your library</Badge>}
      {row.kind !== "new" && row.share >= 30 && <Badge tone="green">High demand</Badge>}
      {row.kind !== "new" && row.share < 10 && <Badge tone="slate">Low demand</Badge>}
      {row.trending && (
        <Badge tone="amber">
          <Flame className="h-3 w-3" /> Trending
        </Badge>
      )}
    </div>
  );
}
