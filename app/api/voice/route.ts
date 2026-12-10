// POST /api/voice — {text} → audio/wav. Speaks a press answer with Sarvam AI
// text-to-speech. The subscription key never leaves the server; when it is
// missing or the upstream fails the route answers 503 and the stage stays
// silent.
import { clientKey, createRateLimiter } from "@/lib/rate-limit";
import { MAX_VOICE_CHARS } from "@/components/press/qa";

// Always run per request; never prerender or cache.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SARVAM_URL = "https://api.sarvam.ai/text-to-speech";
const UPSTREAM_TIMEOUT_MS = 12_000;
const MAX_BODY_BYTES = 4_096;

// Canned answers are voiced too, so allow more calls than /api/talk.
const limiter = createRateLimiter({
  perKey: { limit: 30, windowMs: 10 * 60_000 },
  global: { limit: 600, windowMs: 60 * 60_000 },
});

function fail(
  error: string,
  status: number,
  headers: Record<string, string> = {},
) {
  return Response.json(
    { error },
    { status, headers: { "cache-control": "no-store", ...headers } },
  );
}

function num(
  value: string | undefined,
  lo: number,
  hi: number,
  fallback: number,
) {
  const n = Number(value);
  if (value === undefined || value.trim() === "" || !Number.isFinite(n)) {
    return fallback;
  }
  return Math.min(hi, Math.max(lo, n));
}

async function readText(request: Request): Promise<string | null> {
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
  if (!data || typeof data !== "object" || !("text" in data)) return null;
  const { text } = data;
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_VOICE_CHARS) return null;
  return trimmed;
}

export async function POST(request: Request) {
  const text = await readText(request);
  if (text === null) {
    return fail(
      `Send JSON {"text": "..."} with 1–${MAX_VOICE_CHARS} characters.`,
      400,
    );
  }

  const limit = limiter.check(clientKey(request));
  if (!limit.ok) {
    return fail("Too many requests", 429, {
      "retry-after": String(limit.retryAfter),
    });
  }

  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) return fail("Voice is not configured", 503);

  // Request shape matches the working Sarvam call in dawai-saathi
  // (server/speech.js): `text`, bulbul:v3 by default.
  const model = process.env.SARVAM_TTS_MODEL?.trim() || "bulbul:v3";
  const speaker = process.env.SARVAM_VOICE?.trim();
  const body = {
    text,
    target_language_code: "en-IN",
    ...(speaker ? { speaker } : {}),
    model,
    pace: num(process.env.SARVAM_PACE, 0.5, 2, 1),
    pitch: num(process.env.SARVAM_PITCH, -0.75, 0.75, 0),
    loudness: num(process.env.SARVAM_LOUDNESS, 0.3, 3, 1.2),
    enable_preprocessing: true,
  };

  try {
    const upstream = await fetch(SARVAM_URL, {
      method: "POST",
      headers: {
        "api-subscription-key": key,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!upstream.ok) {
      console.warn(`[api/voice] upstream ${upstream.status}`);
      return fail("Voice is unavailable", 503);
    }
    const data: unknown = await upstream.json();
    const audios =
      data && typeof data === "object" && "audios" in data
        ? (data as { audios: unknown }).audios
        : null;
    const first = Array.isArray(audios) ? audios[0] : null;
    if (typeof first !== "string" || !first) {
      return fail("Voice is unavailable", 503);
    }
    const bytes = Buffer.from(first, "base64");
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": "audio/wav",
        "content-length": String(bytes.byteLength),
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "error";
    console.warn(`[api/voice] upstream failed: ${name}`);
    return fail("Voice is unavailable", 503);
  }
}
