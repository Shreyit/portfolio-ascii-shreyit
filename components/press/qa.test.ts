import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FALLBACK_ANSWER,
  MAX_QUESTION_CHARS,
  MAX_VOICE_CHARS,
  MIC_LABELS,
  NAMEPLATE,
  OUTLETS,
  PRESS_QA,
} from "./qa";

const ROOT = join(__dirname, "..", "..");
const FACTS = join(ROOT, ".research", "project-facts.md");
// Answers sourced from the (git-ignored) research notes rather than content/.
const FROM_NOTES = new Set(["nyc-taxi", "maxent"]);

function corpus(includeNotes: boolean): string {
  const dir = join(ROOT, "content");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map((f) => readFileSync(join(dir, f), "utf8"));
  if (includeNotes && existsSync(FACTS))
    files.push(readFileSync(FACTS, "utf8"));
  return files.join("\n");
}

function sentences(text: string): number {
  return text.split(/[.!?](?:\s|$)/).filter((s) => s.trim()).length;
}

describe("press Q&A data", () => {
  it("has about ten questions with unique ids", () => {
    expect(PRESS_QA.length).toBeGreaterThanOrEqual(9);
    expect(PRESS_QA.length).toBeLessThanOrEqual(12);
    const ids = PRESS_QA.map((qa) => qa.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("covers the requested topics", () => {
    const ids = PRESS_QA.map((qa) => qa.id);
    for (const id of [
      "who",
      "study",
      "internship",
      "nyc-taxi",
      "nainital",
      "maxent",
      "blitz",
      "sankhya",
      "stack",
      "open",
    ]) {
      expect(ids).toContain(id);
    }
  });

  it.each(PRESS_QA.map((qa) => [qa.id, qa] as const))(
    "%s is short enough to type, speak and ask",
    (_id, qa) => {
      expect(qa.question.length).toBeGreaterThan(0);
      expect(qa.question.length).toBeLessThanOrEqual(MAX_QUESTION_CHARS);
      expect(qa.answer.length).toBeLessThanOrEqual(MAX_VOICE_CHARS);
      expect(sentences(qa.answer)).toBeLessThanOrEqual(2);
      expect(qa.topic.length).toBeLessThanOrEqual(40);
    },
  );

  it("quotes only numbers that appear in the source content", () => {
    const withNotes = existsSync(FACTS);
    const text = corpus(withNotes);
    for (const qa of PRESS_QA) {
      if (FROM_NOTES.has(qa.id) && !withNotes) continue;
      const numbers = qa.answer.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
      for (const n of numbers) {
        expect(text, `${qa.id}: ${n}`).toContain(n);
      }
    }
  });

  it("answers the open-to-work question as agreed", () => {
    const open = PRESS_QA.find((qa) => qa.id === "open");
    expect(open?.answer).toMatch(/internships and collaborations/);
    expect(open?.answer).toMatch(/contact links/);
  });

  it("keeps outlets, mics and the nameplate sensible", () => {
    expect(new Set(OUTLETS).size).toBe(OUTLETS.length);
    expect(MIC_LABELS.length).toBeGreaterThanOrEqual(4);
    expect(MIC_LABELS.length).toBeLessThanOrEqual(5);
    expect(NAMEPLATE).toBe("SHREYIT SINHA · analytics × sustainability");
    expect(FALLBACK_ANSWER.length).toBeLessThanOrEqual(MAX_VOICE_CHARS);
  });
});
