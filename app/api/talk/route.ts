// POST /api/talk — {question} → {answer}. Free-form press questions are
// answered by OpenAI (Responses API, plain fetch) from the portfolio's public
// content only. The key never leaves the server; failures degrade to a canned
// answer so the stage keeps working.
import { clientKey, createRateLimiter } from "@/lib/rate-limit";
import { FALLBACK_ANSWER, MAX_QUESTION_CHARS } from "@/components/press/qa";
import { buildInstructions } from "./prompt";

// Always run per request; never prerender or cache.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const OPENAI_URL = "https://api.openai.com/v1/responses";
const UPSTREAM_TIMEOUT_MS = 12_000;
const MAX_BODY_BYTES = 4_096;
const MAX_ANSWER_WORDS = 70;

const limiter = createRateLimiter({
  perKey: { limit: 8, windowMs: 10 * 60_000 },
  global: { limit: 300, windowMs: 60 * 60_000 },
});

const RATE_LIMITED_ANSWER =
  "That's a lot of questions at once! Give me a few minutes, or click a journalist for the questions I get asked most.";

function reply(
  body: Record<string, unknown>,
  status = 200,
  headers: Record<string, string> = {},
) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store", ...headers },
  });
}

/** The question, or null when the body is not {question: 1–240 chars}. */
async function readQuestion(request: Request): Promise<string | null> {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return null;
  }
  if (!raw || raw.length > MAX_BODY_BYTES) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || !("question" in data)) return null;
  const { question } = data;
  if (typeof question !== "string") return null;
  const trimmed = question.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_QUESTION_CHARS) return null;
  return trimmed;
}

/** Pulls the text out of a Responses API payload. */
function outputText(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const record = data as Record<string, unknown>;
  if (typeof record.output_text === "string") return record.output_text;
  const output = Array.isArray(record.output) ? record.output : [];
  const texts: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const content = (item as Record<string, unknown>).content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (
        part &&
        typeof part === "object" &&
        (part as Record<string, unknown>).type === "output_text" &&
        typeof (part as Record<string, unknown>).text === "string"
      ) {
        texts.push((part as Record<string, string>).text ?? "");
      }
    }
  }
  return texts.join("");
}

/** Plain text, capped near the word limit at a sentence boundary if possible. */
function tidyAnswer(text: string): string {
  const plain = text
    .replace(/[*_`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const words = plain.split(" ");
  if (words.length <= MAX_ANSWER_WORDS) return plain;
  const cut = words.slice(0, MAX_ANSWER_WORDS).join(" ");
  const stop = Math.max(
    cut.lastIndexOf(". "),
    cut.lastIndexOf("! "),
    cut.lastIndexOf("? "),
  );
  return stop > 40 ? cut.slice(0, stop + 1) : `${cut}…`;
}

export async function POST(request: Request) {
  const question = await readQuestion(request);
  if (question === null) {
    return reply(
      {
        error: `Send JSON {"question": "..."} with 1–${MAX_QUESTION_CHARS} characters.`,
      },
      400,
    );
  }

  const limit = limiter.check(clientKey(request));
  if (!limit.ok) {
    return reply({ answer: RATE_LIMITED_ANSWER }, 429, {
      "retry-after": String(limit.retryAfter),
    });
  }

  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) return reply({ answer: FALLBACK_ANSWER }, 503);
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
  const reasoning = /^(o\d|gpt-5)/.test(model);

  try {
    const upstream = await fetch(OPENAI_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        instructions: buildInstructions(),
        input: question,
        max_output_tokens: reasoning ? 1_200 : 300,
        store: false,
        ...(reasoning ? { reasoning: { effort: "low" } } : {}),
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!upstream.ok) {
      // Status only: never log bodies (they may echo request details).
      console.warn(`[api/talk] upstream ${upstream.status}`);
      return reply({ answer: FALLBACK_ANSWER }, 503);
    }
    const answer = tidyAnswer(outputText(await upstream.json()));
    if (!answer) return reply({ answer: FALLBACK_ANSWER }, 503);
    return reply({ answer });
  } catch (error) {
    const name = error instanceof Error ? error.name : "error";
    console.warn(`[api/talk] upstream failed: ${name}`);
    return reply({ answer: FALLBACK_ANSWER }, 503);
  }
}
