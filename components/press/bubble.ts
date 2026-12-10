// ASCII speech bubbles. Text is wrapped to a fixed width first, so typing
// reveals characters into a stable box instead of reflowing it.

/**
 * Folds text to Latin-1 so every glyph exists in the site's font subset and
 * keeps the monospace grid (free-form model answers may use smart quotes).
 */
export function toLatin1(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u2022\u2023\u25CF]/g, "·")
    .replace(/[^\u0000-\u00ff]/g, "");
}

/** Greedy word wrap; words longer than the width are split. */
export function wrap(text: string, width: number): string[] {
  const words = toLatin1(text).trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (let word of words) {
    while (Array.from(word).length > width) {
      if (line) {
        lines.push(line);
        line = "";
      }
      const chars = Array.from(word);
      lines.push(chars.slice(0, width).join(""));
      word = chars.slice(width).join("");
    }
    if (!line) {
      line = word;
    } else if (Array.from(line).length + 1 + Array.from(word).length <= width) {
      line += " " + word;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** The first `count` characters of the wrapped lines (line breaks free). */
export function reveal(lines: readonly string[], count: number): string[] {
  let left = Math.max(0, count);
  return lines.map((line) => {
    const chars = Array.from(line);
    const shown = chars.slice(0, left).join("");
    left = Math.max(0, left - chars.length);
    return shown;
  });
}

/** Total visible characters of wrapped lines. */
export function charCount(lines: readonly string[]): number {
  return lines.reduce((n, l) => n + Array.from(l).length, 0);
}

function pad(s: string, width: number): string {
  const len = Array.from(s).length;
  return len >= width ? s : s + " ".repeat(width - len);
}

export interface BubbleRow {
  /** Border/tail characters before the text. */
  pre: string;
  /** Text (already padded to the bubble width). */
  text: string;
  /** Border after the text. */
  post: string;
  /** The speaker label row. */
  label?: boolean;
}

/** A question bubble with its tail pointing down-left at the asker. */
export function questionRows(
  label: string,
  lines: readonly string[],
  width: number,
): BubbleRow[] {
  const bar = "-".repeat(width + 2);
  const rows: BubbleRow[] = [{ pre: "." + bar + ".", text: "", post: "" }];
  rows.push({ pre: "| ", text: pad(label, width), post: " |", label: true });
  for (const line of lines) {
    rows.push({ pre: "| ", text: pad(line, width), post: " |" });
  }
  rows.push({
    pre: "'---.  ." + "-".repeat(Math.max(0, width - 5)) + "'",
    text: "",
    post: "",
  });
  rows.push({ pre: "     \\ |", text: "", post: "" });
  rows.push({ pre: "      \\|", text: "", post: "" });
  return rows;
}

/** An answer bubble with its tail pointing left at the speaker. */
export function answerRows(
  label: string,
  lines: readonly string[],
  width: number,
): BubbleRow[] {
  const body = [label, ...lines];
  while (body.length < 3) body.push("");
  const bar = "-".repeat(width + 2);
  const rows: BubbleRow[] = [{ pre: "   ." + bar + ".", text: "", post: "" }];
  body.forEach((line, i) => {
    const pre =
      i === 0 ? "  /  " : i === 1 ? " <   " : i === 2 ? "  \\  " : "   | ";
    rows.push({ pre, text: pad(line, width), post: " |", label: i === 0 });
  });
  rows.push({ pre: "   '" + bar + "'", text: "", post: "" });
  return rows;
}

export const QUESTION_WIDTH = 30;
export const ANSWER_WIDTH = 32;
