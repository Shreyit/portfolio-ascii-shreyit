// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FALLBACK_ANSWER } from "@/components/press/qa";

type Route = typeof import("./route");

async function freshRoute(): Promise<Route> {
  vi.resetModules();
  return import("./route");
}

function post(body: unknown, ip = "203.0.113.7") {
  return new Request("http://localhost/api/talk", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function upstreamOk(text: string) {
  return new Response(
    JSON.stringify({
      output: [
        { type: "reasoning", content: [] },
        { type: "message", content: [{ type: "output_text", text }] },
      ],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.stubEnv("OPENAI_MODEL", "test-model");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/talk", () => {
  it.each([
    ["not JSON", "{nope"],
    ["missing question", { q: "hi" }],
    ["non-string", { question: 42 }],
    ["blank", { question: "    " }],
    ["too long", { question: "x".repeat(241) }],
  ])("rejects %s with 400", async (_label, body) => {
    const { POST } = await freshRoute();
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers from the model and keeps the key server-side", async () => {
    const { POST } = await freshRoute();
    fetchMock.mockResolvedValueOnce(upstreamOk("I study **analytics**."));
    const res = await POST(post({ question: "  What do you study?  " }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ answer: "I study analytics." });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/responses");
    const headers = init?.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer test-key");
    const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sent.model).toBe("test-model");
    expect(sent.input).toBe("What do you study?");
    expect(String(sent.instructions)).toContain("Shreyit Sinha");
    expect(String(sent.instructions)).toContain("at most 60 words");
  });

  it("accepts exactly 240 characters", async () => {
    const { POST } = await freshRoute();
    fetchMock.mockResolvedValueOnce(upstreamOk("Sure."));
    const res = await POST(post({ question: "y".repeat(240) }));
    expect(res.status).toBe(200);
  });

  it("falls back with 503 when the key is missing", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const { POST } = await freshRoute();
    const res = await POST(post({ question: "Who are you?" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ answer: FALLBACK_ANSWER });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back with 503 when the upstream errors or throws", async () => {
    const { POST } = await freshRoute();
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }));
    const first = await POST(
      post({ question: "Who are you?" }, "198.51.100.1"),
    );
    expect(first.status).toBe(503);
    expect(await first.json()).toEqual({ answer: FALLBACK_ANSWER });

    fetchMock.mockRejectedValueOnce(
      new DOMException("timed out", "TimeoutError"),
    );
    const second = await POST(
      post({ question: "Who are you?" }, "198.51.100.2"),
    );
    expect(second.status).toBe(503);
    expect(await second.json()).toEqual({ answer: FALLBACK_ANSWER });
  });

  it("rate-limits each IP to 8 questions per 10 minutes", async () => {
    const { POST } = await freshRoute();
    fetchMock.mockImplementation(async () => upstreamOk("Hello."));
    for (let i = 0; i < 8; i++) {
      const res = await POST(post({ question: `q${i}` }, "192.0.2.10"));
      expect(res.status).toBe(200);
    }
    const limited = await POST(post({ question: "one more" }, "192.0.2.10"));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toMatch(/^\d+$/);
    const body = (await limited.json()) as { answer: string };
    expect(body.answer.length).toBeGreaterThan(0);

    // Someone else is unaffected.
    const other = await POST(post({ question: "hi" }, "192.0.2.11"));
    expect(other.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(9);
  });
});
