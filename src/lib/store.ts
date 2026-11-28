"use client";

import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { addMarketEvidence, readinessOf, roleFitScore, type RoadStatus } from "./engine";
import { BANK } from "./interview";
import { EMPTY_MARKET, mergeCatalog, sanitizeMarketState, toSkillDefs, type MarketReport, type MarketState } from "./market";
import {
  dynamicSkillsToDefs,
  EMPTY_JOBICY_STATE,
  mergeDynamicCatalog,
  sanitizeJobicyState,
  type JobicyCachedResult,
  type JobicyMarketAnalysis,
  type JobicyMarketState,
} from "./marketSkills";
import { ROLES } from "./roles";
import type { SkillDef } from "./skills";
import type { DeliveryMetrics, GapReport, GithubSummary, PresenceMetrics, Twin, TwinInputs } from "./types";

export interface InterviewRecord {
  at: string;
  overall: number;
  questions: number;
  topics: { topic: string; conceptual: number; practical: number; overall: number; reached: string }[];
  delivery?: DeliveryMetrics;
  presence?: PresenceMetrics;
}

interface State {
  inputs: TwinInputs;
  twin: Twin | null;
  github?: GithubSummary;
  gap?: GapReport & { jd: string; source?: string };
  interviews: InterviewRecord[];
  roadmap: Record<string, Record<string, RoadStatus>>;
  setInputs: (p: Partial<TwinInputs>) => void;
  setTwin: (t: Twin) => void;
  setGithub: (g?: GithubSummary) => void;
  setGap: (g: State["gap"]) => void;
  addInterview: (r: InterviewRecord) => void;
  setRoadStatus: (role: string, skill: string, s: RoadStatus | null) => void;
  market: MarketState;
  setMarketReport: (r: MarketReport) => void;
  /** Activates reviewed skills; returns market skills newly found in the user's own inputs. */
  approveMarketSkills: (keys: string[]) => string[];
  dismissMarketSkills: (keys: string[]) => void;
  removeMarketSkill: (key: string) => void;
  jobicy: JobicyMarketState;
  setJobicyAnalysis: (analysis: JobicyMarketAnalysis, cache?: JobicyCachedResult) => void;
  approveJobicySkills: (ids: string[]) => string[];
  rejectJobicySkills: (ids: string[]) => void;
  removeJobicySkill: (id: string) => void;
  clearRejectedJobicySkills: () => void;
  reset: () => void;
}

const EMPTY: TwinInputs = { resumeText: "", linkedinText: "", projectsText: "", certificationsText: "", skillsText: "", githubUser: "", targetRole: "" };

export const useApp = create<State>()(
  persist(
    (set, get) => ({
      inputs: EMPTY,
      twin: null,
      interviews: [],
      roadmap: {},
      setInputs: (p) => set({ inputs: { ...get().inputs, ...p } }),
      setTwin: (twin) => set({ twin }),
      setGithub: (github) => set({ github }),
      setGap: (gap) => set({ gap }),
      addInterview: (r) => {
        const twin = get().twin;
        if (twin) {
          const technical = twin.technical.map((s) => {
            const topic = r.topics.find((t) => BANK[t.topic]?.skills.includes(s.name));
            if (!topic) return s;
            const delta = Math.round((topic.overall - 5) * 2);
            return { ...s, strength: Math.max(10, Math.min(98, s.strength + delta)) };
          });
          const next = { ...twin, technical };
          next.roleFit = ROLES.map((role) => ({ id: role.id, title: role.title, score: roleFitScore(technical, role) })).sort((a, b) => b.score - a.score);
          next.history = [...twin.history, { at: r.at, readiness: readinessOf(next), note: `Interview: ${r.overall}/10` }].slice(-20);
          set({ twin: next });
        }
        set({ interviews: [r, ...get().interviews].slice(0, 20) });
      },
      setRoadStatus: (role, skill, s) => {
        const cur = { ...(get().roadmap[role] ?? {}) };
        if (s) cur[skill] = s;
        else delete cur[skill];
        set({ roadmap: { ...get().roadmap, [role]: cur } });
      },
      market: EMPTY_MARKET,
      setMarketReport: (report) => {
        const m = get().market;
        const active = new Set(m.active.map((a) => a.key));
        const seen = new Map(report.rows.filter((r) => r.kind === "market").map((r) => [r.name, r]));
        const refreshed = m.active.map((a) => {
          const r = seen.get(a.name);
          return r ? { ...a, jobs: r.jobs, share: r.share, roles: [...new Set([...a.roles, ...r.roles])], lastUpdated: report.at } : a;
        });
        const pending = mergeCatalog([], report.suggestions.filter((s) => !active.has(s.key)), report.at);
        set({ market: { active: refreshed, pending, report, updatedAt: report.at } });
      },
      approveMarketSkills: (keys) => {
        const m = get().market;
        const chosen = m.pending.filter((p) => keys.includes(p.key));
        const active = mergeCatalog(m.active, chosen);
        set({ market: { ...m, active, pending: m.pending.filter((p) => !keys.includes(p.key)), loadError: undefined } });
        const { twin, inputs, github } = get();
        if (!twin || !chosen.length) return [];
        const { twin: next, added } = addMarketEvidence(twin, inputs, github, toSkillDefs(chosen));
        if (added.length) set({ twin: next });
        return added;
      },
      dismissMarketSkills: (keys) => {
        const m = get().market;
        set({ market: { ...m, pending: m.pending.filter((p) => !keys.includes(p.key)) } });
      },
      removeMarketSkill: (key) => {
        const m = get().market;
        const gone = m.active.find((a) => a.key === key);
        const twin = get().twin;
        set({ market: { ...m, active: m.active.filter((a) => a.key !== key) } });
        if (twin && gone) set({ twin: { ...twin, technical: twin.technical.filter((s) => !(s.market && s.name === gone.name)) } });
      },
      jobicy: EMPTY_JOBICY_STATE,
      setJobicyAnalysis: (analysis, cache) => {
        const j = get().jobicy;
        const activeIds = new Set(j.active.map((a) => a.id));
        const rejectedSet = new Set(j.rejectedIds);
        const seen = new Map(analysis.rows.filter((r) => r.origin === "approved-market").map((r) => [r.id, r]));
        const refreshed = j.active.map((a) => {
          const row = seen.get(a.id);
          return row
            ? {
                ...a,
                jobCount: row.jobCount,
                demandPercentage: row.demandPercentage,
                distinctCompanyCount: row.distinctCompanyCount,
                associatedCategories: [...new Set([...a.associatedCategories, ...row.associatedCategories.map((c) => c.name)])].slice(0, 10),
                roles: [...new Set([...a.roles, ...row.roles])],
                lastUpdated: analysis.at,
              }
            : a;
        });
        const pending = mergeDynamicCatalog(
          [],
          analysis.suggestions.filter((s) => !activeIds.has(s.id) && !rejectedSet.has(s.id)),
          analysis.at,
        );
        set({
          jobicy: {
            ...j,
            active: refreshed,
            pending,
            analysis,
            cache: cache ?? j.cache,
            updatedAt: analysis.at,
            loadError: undefined,
          },
        });
      },
      approveJobicySkills: (ids) => {
        const j = get().jobicy;
        const idSet = new Set(ids);
        const chosen = j.pending
          .filter((p) => idSet.has(p.id))
          .map((p) => ({ ...p, approvalStatus: "Approved" as const }));
        if (!chosen.length) return [];
        const active = mergeDynamicCatalog(j.active, chosen);
        set({
          jobicy: {
            ...j,
            active,
            pending: j.pending.filter((p) => !idSet.has(p.id)),
            rejectedIds: j.rejectedIds.filter((id) => !idSet.has(id)),
            loadError: undefined,
          },
        });
        const { twin, inputs, github } = get();
        if (!twin) return [];
        // Only scans user's own resume/GitHub/LinkedIn for the newly approved skills;
        // never alters existing proficiency or marks unmentioned skills as proven.
        const { twin: next, added } = addMarketEvidence(twin, inputs, github, dynamicSkillsToDefs(chosen));
        if (added.length) set({ twin: next });
        return added;
      },
      rejectJobicySkills: (ids) => {
        const j = get().jobicy;
        const idSet = new Set(ids);
        set({
          jobicy: {
            ...j,
            pending: j.pending.filter((p) => !idSet.has(p.id)),
            rejectedIds: [...new Set([...j.rejectedIds, ...ids])],
          },
        });
      },
      removeJobicySkill: (id) => {
        const j = get().jobicy;
        const gone = j.active.find((a) => a.id === id);
        const twin = get().twin;
        set({ jobicy: { ...j, active: j.active.filter((a) => a.id !== id) } });
        if (twin && gone) {
          set({ twin: { ...twin, technical: twin.technical.filter((s) => !(s.market && s.name === gone.name)) } });
        }
      },
      clearRejectedJobicySkills: () => {
        const j = get().jobicy;
        set({ jobicy: { ...j, rejectedIds: [] } });
      },
      reset: () => set({ inputs: EMPTY, twin: null, github: undefined, gap: undefined, interviews: [], roadmap: {} }),
    }),
    {
      name: "careertwin-v1",
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>;
        return {
          ...current,
          ...p,
          market: sanitizeMarketState(p.market),
          jobicy: sanitizeJobicyState(p.jobicy),
        };
      },
    },
  ),
);

/** Active market-skill definitions (Jobicy + legacy catalog) to send with engine requests. */
export const marketSkillDefs = (): SkillDef[] => {
  const { market, jobicy } = useApp.getState();
  const byName = new Map<string, SkillDef>();
  for (const d of toSkillDefs(market.active)) byName.set(d.name, d);
  for (const d of dynamicSkillsToDefs(jobicy.active)) byName.set(d.name, d);
  return [...byName.values()];
};

const noop = () => () => {};
export const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}
