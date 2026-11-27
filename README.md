# CareerTwin — AI Resume & Interview Coach

> Don't just fix your resume. Build your **Career Digital Twin** — an AI profile that evolves with you and tells you exactly what to do next.

## Quick start

```bash
cd careertwin
npm install
cp .env.example .env.local   # optional: add GEMINI_API_KEY or OPENAI_API_KEY (Groq works too)
npm run dev                   # http://localhost:3000
```

For the live demo, use a production build (faster, no dev overlay):

```bash
npm run build && npm start
```

No API key? Everything still works. A deterministic rule engine powers every feature offline, and each result is tagged **AI-generated** or **Rule engine** so judges can see which path ran. Click **"Try with demo profile"** on the home page to load a sample student.

Use **Chrome or Edge** for voice answers (Web Speech API). Webcam analysis runs fully on-device with MediaPipe (model files are bundled in `public/mediapipe`).

## Tech stack

| Layer | Choice |
|---|---|
| App | Next.js 16 (App Router, Route Handlers), React 19, TypeScript 5 |
| UI | Tailwind CSS 4, Lucide icons |
| Client state | Zustand, persisted in `localStorage` |
| Resume parsing | unpdf (PDF.js), on the Next.js server |
| Skill / role engine | TypeScript in `src/lib` — 87 skills, 10 role models, interview state machine |
| Face presence | MediaPipe Tasks Vision (`FaceLandmarker`), WASM + model served from `public/mediapipe`, runs in the browser |
| Speech | Web Speech API (transcript) and Web Audio (pace, pauses). Spoken questions use the browser’s speech synthesis |
| Optional language model | Google Gemini (`gemini-2.5-flash` by default) **or** any OpenAI-compatible API (OpenAI `gpt-4o-mini`, Groq, etc.) |
| External data | GitHub REST API for a public profile (not a model) |

No database. The twin, gap report, interview history, and roadmap live in the browser.

## What is offloaded to a cloud AI

Only wording goes to a cloud model, and only when `GEMINI_API_KEY` or `OPENAI_API_KEY` is set. The call is made from the Next.js server (`src/lib/llm.ts`). Gemini is used if its key is present; otherwise the OpenAI-compatible endpoint is used. The sidebar shows which one is active.

Scores, matches, and the decision to raise or lower interview difficulty are computed locally and are not asked of the model.

| Feature | Sent to the cloud model | Kept on our side |
|---|---|---|
| Digital Twin | Headline, summary, archetype, and the wording of strengths and weak areas | Skill detection, evidence scores, role-fit percentages, projects, experience, education |
| Ask your twin | The chat reply | The profile it is allowed to talk about |
| JD Gap Detector | The 30-day plan text and the one-line verdict | Match %, per-skill ✓ / ◌ / ✗, which skills are missing |
| Adaptive interview | The question text, and a second opinion on the answer | The 44-question bank, the next-difficulty decision, the fallback grade |
| Hire-me pitch | The spoken pitch | Which facts it may use (proved skills, projects, interview topics) |
| Truth Checker | The rewritten bullet | Which lines are hype, the credibility score, the evidence questions |

If the key is missing, the request errors, or the model returns bad JSON, that cell falls back to the local engine. The card is tagged **AI-generated** or **Rule engine**.

Two other network calls are not this language model:

- **GitHub.** Fetching a public profile (`/api/github`) hits `api.github.com`. That response is languages, repos, and stars. Skill names are extracted locally.
- **Speech-to-text.** Chrome’s Web Speech API transcribes the microphone in the browser’s own speech service (Google, in Chrome). Our server never receives the audio. Pause detection, filler counts, and the webcam all stay on the device. Speech synthesis for “read the question aloud” is local to the browser.

## Features

| # | Feature | What makes it different |
|---|---------|-------------------------|
| 1 | **Career Digital Twin** (`/twin`) | Resume PDF + GitHub API + LinkedIn + certs → profile tree (skills, soft skills, projects, experience, education, strengths, weak areas, target career). Every skill has an **evidence trail** (listed → project → work → GitHub → cert). "Ask your twin" chat. |
| 2 | **JD → Gap Detector** (`/gap`) | Paste a title or full JD → weighted match %, ✓ / ◌ / ✗ per requirement, understands "Python, Java **or** C++", company emphasis (Google → DSA + System Design). Generates a **30-day plan that reuses your existing projects**. |
| 3 | **Adaptive AI Interviewer** (`/interview`) | Scores **conceptual vs practical** knowledge separately. Easy → Medium → Hard → Scenario, with targeted follow-ups. Shows the interviewer's reasoning live ("Conceptual: Strong · Practical: Weak → asking a practical follow-up"). |
| 4 | **Speech & Presence Coach** | WPM, filler words, long pauses (WebAudio), hedging, clarity, delivery confidence. Webcam: face visible %, looking away %, movement, posture shifts. **Consent-gated, local-only, no emotion/personality inference.** |
| 5 | **"Why hire you?" Pitch** (`/pitch`) | Resume + JD + interview strengths → 30-second pitch. "Compare 4 companies" shows Google / Microsoft / Amazon / Startup variants side by side. Text-to-speech playback + practise-by-voice timer. |
| 6 | **Resume Truth Checker** (`/truth`) | Flags hype without evidence ("highly scalable", "robust", "significantly"), asks evidence questions, rewrites using **only facts you provide**. Per-bullet credibility score. |
| 7 | **ATS Simulator** (`/ats`) | Same resume scored against 10 job families + your JD. Splits keywords into **Proven / Listed-but-unproven / Missing — learn first, don't claim**. ATS parse-ability checklist. |
| 8 | **Career Roadmap** (`/roadmap`) | Role skill tree (Programming / ML / Systems / GenAI …) → Projects → Internship → Job, auto-marked ✓ Learned / 🟡 Learning / 🔴 Missing from evidence. Click to update. |

**The twin evolves.** Mock-interview results adjust skill strengths and role readiness, and every change is plotted on the dashboard timeline.

## Naukri market skills (`/roadmap` → "Update Skills from Naukri")

Analyses job postings, ranks the skills employers ask for, and grows CareerTwin's skill library beyond the 87 built-in skills.

**How Naukri data is accessed.** Naukri has no public job-search API, and its Terms prohibit extracting data "using any automated process such as spiders, crawlers etc." without written authorisation from Info Edge. Its `robots.txt` also blocks AI crawlers. CareerTwin therefore **never scrapes naukri.com**. There are three sources:

| Source | When to use it |
|---|---|
| **Authorised feed** | Set `NAUKRI_FEED_URL` (and optionally `NAUKRI_FEED_TOKEN`) to a feed you are licensed to use, such as a Naukri/Info Edge partner export or a licensed data provider. The server sends `GET <url>?role=&location=&q=&limit=200` and expects a JSON array of jobs, or `{ "jobs": [...] }`, with fields like `title`, `company`, `location`, `description`, `keySkills`, `preferredSkills`, `experience`, `url`. Common Naukri field names (`jobDescription`, `tagsAndSkills`, `placeholders`, `jdURL`) are also accepted. The token stays on the server. Requests time out after 15 s, are limited to one every 10 s, and handle `429 Retry-After`. |
| **Paste / import** | Copy postings you opened on naukri.com into the box, separated by `---`. Fields such as `Job Title:`, `Company:`, `Location:`, `Experience:`, `Key Skills`, `URL:` are recognised. Naukri's "Key Skills" chip list is recognised too, with starred chips treated as preferred skills. A `.txt` or `.json` export is also accepted. |
| **Demo data** | 11 fictional postings (one deliberate duplicate), always labelled **DEMO DATA** and never presented as fetched from Naukri. |

**How skill extraction works.** Extraction is deterministic local TypeScript in `src/lib/market.ts`. Job text never goes to an LLM, and it is treated as data, never as instructions.

1. Postings are sanitised (HTML, scripts and control characters removed, lengths capped, URLs restricted to http(s)), then deduplicated by URL, by title + company + location, and by description fingerprint. Role, location (with city aliases like Bengaluru/Bangalore) and keyword filters are then applied.
2. Every posting is matched against the 87-skill base catalog and its aliases, your approved market skills, and a vocabulary of 87 real market skills that the base catalog lacks (Kafka, Snowflake, Playwright, Generative AI, Ansible, Grafana, domains such as BFSI…).
3. Unknown terms from structured "Key Skills" lists and from phrases like "experience with X" are normalised. Versions are stripped and spellings unified (`Node.js` = `node js` = `NodeJS`). Generic phrases ("good communication", "B.Tech", "2+ years") are rejected.
4. For each skill the engine computes how many postings mention it, the % of postings, trending status (≥25% of postings and at least 2), role association, high and low demand, and soft-skill asks.
5. A new term is only *suggested* if it is in the vocabulary or appears in at least 2 postings. Terms seen once are shown but not suggested.

**How the local catalog is updated.** `skills.ts` is never modified at runtime. Suggestions go to a **review queue**, and only the skills you approve become active. Active market skills are stored in the Zustand store (`market` in `careertwin-v1`, `localStorage`), each with its source, first-seen and last-updated dates, and demand. `withExtraSkills()` overlays them on the base catalog whenever the engine runs: twin building, the JD gap detector, and the roadmap's "Market demand" column. Base skills can never be overridden. Saved data is validated on load, and corrupt entries are dropped so the base catalog keeps working. A failed fetch never changes the library.

Market skills are **recommendations, not skills you have**. Approving one only re-scans *your own* resume, GitHub and LinkedIn text. If you mention it there, it gets that evidence (for example "listed" means 🟡 Learning). Otherwise it shows as 🔴 Missing. Existing skill evidence and strengths are never changed. The market column is excluded from roadmap progress. Your resume and twin are never sent to Naukri or the feed; only the role, location and keyword filters are.

## Architecture

```
Browser (Next.js App Router, React 19, Tailwind 4)
 ├─ Zustand store (localStorage)  ← twin, gap report, interview history, roadmap
 ├─ Web Speech API + WebAudio     ← transcript, WPM, pauses, fillers
 └─ MediaPipe FaceLandmarker WASM ← presence signals, on-device only
        │ JSON
Next.js Route Handlers (/api/*)
 ├─ parse     PDF → text (unpdf)
 ├─ github    GitHub REST API → languages, repos, skills
 ├─ twin      rule engine builds twin → LLM enriches narrative
 ├─ ask / gap / interview / pitch / rewrite
 ├─ jobs      authorised Naukri feed | pasted import | demo → sanitised, deduped postings
 └─ lib/llm   Gemini | OpenAI-compatible (Groq) | none → automatic fallback
Core engine (src/lib, pure TypeScript, unit-testable)
 ├─ skills.ts     87 skills with 150+ aliases, implication graph (MySQL ⇒ SQL)
 ├─ roles.ts      10 role models (weighted skills, pillars), company flavours, learning guides
 ├─ engine.ts     parsing, evidence scoring, role fit, JD gap, 30-day plan, ATS, truth check, pitch
 ├─ interview.ts  44-question bank × 4 levels, evaluator, adaptive state machine
 ├─ jobs.ts       posting sanitiser, Naukri paste/JSON parser, dedup, role/location filters
 └─ market.ts     skill extraction, demand stats, market-skill catalog merge + validation
```

**Hybrid design.** Scores are computed by the deterministic engine, so they're explainable and stable. The LLM adds language: narratives, plans, dynamic questions, rewrites and pitches. Prompts tell the LLM never to invent skills or numbers.


## Rubric mapping

- **Technical implementation (30):** real PDF parsing, live GitHub API, an LLM provider abstraction with graceful fallback, an adaptive state machine, WebAudio signal processing, on-device computer vision (MediaPipe WASM), typed end to end.
- **Impact & problem-solution fit (20):** tells students *what to do next* (plans, roadmaps, rewrites) instead of just giving a score.
- **Innovation (15):** an evolving digital twin, evidence-weighted skills, the truth checker, conceptual-vs-practical adaptive interviewing, the anti-keyword-stuffing ATS.
- **Scalability & feasibility (15):** stateless API routes (serverless-ready on Vercel), webcam/speech processing on the client (zero server cost), works without paid APIs, LLM-agnostic.
- **UX/UI (10):** a single coherent dark UI, explainable scores, source tags on every result.

## Responsible AI

- No emotion, honesty or personality inference from faces. Only observable signals, with explicit consent.
- Video never leaves the browser. Resumes stay in the user's own `localStorage` and are not stored on our server.
- Our server never receives microphone audio. Chrome’s speech-to-text uses the browser’s speech service; everything else about delivery (pace, pauses, fillers) is computed locally.
- Never recommends claiming skills the user lacks. Rewrites use only user-provided evidence.

## Testing

```bash
npm test                 # unit tests: extraction, normalisation, frequency, dedup, catalog merge, /api/jobs
node scripts/smoke.mjs   # exercises every API route against a running server
```
