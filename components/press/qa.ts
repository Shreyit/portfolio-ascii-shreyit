// Canned press-conference Q&A. Every answer is written only from facts in
// content/ (resume, projects, research, skills) and .research/project-facts.md
// — nothing here is invented. Keep answers to two sentences or fewer.
// Plain data, no imports: safe to ship to the client.

export interface PressQa {
  /** Stable id, also used in DOM ids. */
  id: string;
  /** Short topic shown on the TV lower-third ("ON: …"). */
  topic: string;
  question: string;
  answer: string;
}

export const PRESS_QA: readonly PressQa[] = [
  {
    id: "who",
    topic: "introductions",
    question: "Who are you?",
    answer:
      "I'm Shreyit Sinha, an analytics and sustainability student at TISS Mumbai. I build data dashboards, ML models and field research that turn messy data into something people can act on.",
  },
  {
    id: "study",
    topic: "education",
    question: "What do you study?",
    answer:
      "A Bachelor of Science in Analytics and Sustainability Studies at the School of Analytics (formerly LMRF), Tata Institute of Social Sciences, Mumbai, since October 2024. My CGPA is 8.1 through semester IV.",
  },
  {
    id: "internship",
    topic: "current internship",
    question: "Where are you interning right now?",
    answer:
      "I'm a Research & Analysis Intern at CyreneAI, working remotely since December 2026. Before that I was an AI Engineer Intern at AI DataCraftTech in Gurugram from May to December 2026, where I built an NCERT-grounded RAG video pipeline and a real-time multilingual voice tutor with Deepgram, OpenAI and Sarvam AI.",
  },
  {
    id: "nyc-taxi",
    topic: "NYC taxi ML",
    question: "Tell us about the NYC taxi model.",
    answer:
      "It's a two-stage LightGBM pipeline: it predicts 2025 NYC taxi trip duration from pre-trip information, then the metered fare, trained on about 45 million clean trips. On the held-out Nov-Dec test set it reached an MAE of 4.63 minutes for duration and $5.04 for fare.",
  },
  {
    id: "nainital",
    topic: "Nainital tourism research",
    question: "What did you find in Nainital?",
    answer:
      "A 231-resident survey with LMRF and Aarohi Foundation gave a Resident Irritation Index of 1.46, placing Nainital at the Apathy stage of Doxey's Irridex. A companion dashboard scores tourism vulnerability across 9 zones from 1,029 survey responses with a 6-pillar composite index.",
  },
  {
    id: "maxent",
    topic: "habitat suitability (MaxEnt)",
    question: "What was the habitat suitability study?",
    answer:
      "A MaxEnt model of where the invasive shrub Chromolaena odorata could thrive across India, built from 1,232 cleaned presence cells with WorldClim climate, SRTM elevation and Sentinel-2 NDVI. It reached a random-test AUC of 0.9065 and classed 18.1% of the mapped area as suitable.",
  },
  {
    id: "blitz",
    topic: "BLITZ 4.0",
    question: "What is BLITZ?",
    answer:
      "Bachelor's BLITZ 4.0 is the TISS Mumbai sports fest: I was Digital Media & Marketing Head and built its Next.js + Supabase platform for 8 sports and 8 teams. It runs a live auction engine in PL/pgSQL with row locks, idempotent bids and realtime sync.",
  },
  {
    id: "sankhya",
    topic: "Sankhya fest",
    question: "What did you do for Sankhya?",
    answer:
      "I was Convenor of Sankhya, a sustainable cultural fest: I tracked carbon credits, led digital marketing and design, and built the official landing portal. Student footfall rose 34% over the prior year.",
  },
  {
    id: "stack",
    topic: "the stack",
    question: "What's your stack?",
    answer:
      "Python, SQL and R for analysis; pandas, scikit-learn, LightGBM and SHAP for ML; and RAG with the OpenAI API, BGE-M3 embeddings and Qdrant. I ship with FastAPI, PostgreSQL and Supabase, Docker and AWS.",
  },
  {
    id: "open",
    topic: "open to work",
    question: "Are you open to work?",
    answer:
      "Yes: I'm open to internships and collaborations. The contact links are right here on the page.",
  },
];

/** Invented outlets for the press pen (none of these are real publications). */
export const OUTLETS: readonly string[] = [
  "DATA DESK",
  "ESG WIRE",
  "ML WEEKLY",
  "TERRA TV",
  "THE PIPELINE",
  "CAMPUS BEAT",
  "FIELD NOTES",
  "QUERY TIMES",
  "GREEN LEDGER",
  "SIGNAL & NOISE",
];

/** Labels on the desk mics, left to right. */
export const MIC_LABELS: readonly string[] = ["DATA", "ESG", "ML", "TV", "GEO"];

export const NAMEPLATE = "SHREYIT SINHA · analytics × sustainability";

/** The speaker's line before the first question. */
export const OPENING_LINE =
  "Thanks for coming, everyone. Pick a hand, or ask your own question below.";

/** Shown when the live model is unavailable (missing key, upstream error). */
export const FALLBACK_ANSWER =
  "My live line is down right now, so I can't answer that one. Click a journalist for the questions I get asked most, or use the contact links on this page.";

export const MAX_QUESTION_CHARS = 240;
export const MAX_VOICE_CHARS = 400;
