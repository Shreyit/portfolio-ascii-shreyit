"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  BANNER_STROKE,
  CELL_H,
  CELL_W,
  bannerArt,
  hangingIndent,
  isBannerLine,
} from "./layout";
import type { Line, Segment, TerminalData } from "./types";

type CommandsModule = typeof import("./commands");

interface Entry {
  id: number;
  input?: string;
  lines: Line[];
}

interface TerminalProps {
  data: TerminalData;
  /** Server-rendered opening output (e.g. neofetch), shown before any JS. */
  intro: Line[];
  prompt?: string;
}

const MAX_ENTRIES = 200;

// The command set is loaded on first interaction, keeping it off the
// critical path; the intro transcript is already server-rendered.
let commandsPromise: Promise<CommandsModule> | null = null;
function loadCommands(): Promise<CommandsModule> {
  commandsPromise ??= import("./commands");
  return commandsPromise;
}

export function Terminal({
  data,
  intro,
  prompt = "visitor@shreyit:~$",
}: TerminalProps) {
  const [entries, setEntries] = useState<Entry[]>([{ id: 0, lines: intro }]);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<string[]>([]);
  const historyIndex = useRef<number | null>(null);
  const nextId = useRef(1);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  const append = useCallback((entry: Omit<Entry, "id">) => {
    const id = nextId.current;
    nextId.current += 1;
    setEntries((current) => [...current, { id, ...entry }].slice(-MAX_ENTRIES));
  }, []);

  const run = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      setInput("");
      setCandidates([]);
      historyIndex.current = null;
      const nextHistory = trimmed ? [...history, trimmed] : history;
      if (trimmed) setHistory(nextHistory);

      const { runCommand } = await loadCommands();
      const result = runCommand(trimmed, {
        data,
        history: nextHistory,
      });
      if (result.clear) {
        setEntries([]);
        return;
      }
      append({ input: trimmed, lines: result.lines });
    },
    [append, data, history],
  );

  // Keep the newest output in view (inside the log only, not the page).
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [entries, candidates]);

  // "/" focuses the terminal from anywhere, unless the user is typing.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "");
      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const recall = (direction: -1 | 1) => {
    if (!history.length) return;
    const current = historyIndex.current ?? history.length;
    const next = Math.min(history.length, Math.max(0, current + direction));
    historyIndex.current = next;
    setInput(history[next] ?? "");
  };

  const onKeyDown = async (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void run(input);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      recall(-1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      recall(1);
    } else if (event.key === "Tab" && input.trim()) {
      // Only capture Tab when there is something to complete, so keyboard
      // users can still tab out of an empty prompt.
      event.preventDefault();
      const { complete } = await loadCommands();
      const result = complete(input, data);
      setInput(result.value);
      setCandidates(result.candidates);
    } else if (event.key === "l" && event.ctrlKey) {
      event.preventDefault();
      setEntries([]);
    } else if (
      event.key === "c" &&
      event.ctrlKey &&
      !window.getSelection()?.toString()
    ) {
      event.preventDefault();
      append({ input: `${input}^C`, lines: [] });
      setInput("");
    }
  };

  return (
    <section className="terminal" aria-label="Interactive terminal">
      <div className="terminal-bar" aria-hidden="true">
        <span className="terminal-dot" />
        <span className="terminal-dot" />
        <span className="terminal-dot" />
        <span className="terminal-title">~/shreyit — zsh</span>
      </div>
      <div
        ref={logRef}
        className="terminal-body"
        data-scroll-pane
        onPointerEnter={() => void loadCommands()}
        onClick={() => {
          if (!window.getSelection()?.toString()) inputRef.current?.focus();
        }}
      >
        <div role="log" aria-live="polite" aria-relevant="additions">
          {entries.map((entry) => (
            <div key={entry.id} className="terminal-entry">
              {entry.input !== undefined && (
                <div className="terminal-line">
                  <span className="t-prompt">{prompt}</span> {entry.input}
                </div>
              )}
              <Lines lines={entry.lines} onRun={run} />
            </div>
          ))}
          {candidates.length > 0 && (
            <div className="terminal-line t-muted">{candidates.join("  ")}</div>
          )}
        </div>
        <div className="terminal-input-row">
          <label htmlFor={inputId} className="t-prompt">
            {prompt}
          </label>
          <input
            id={inputId}
            ref={inputRef}
            className="terminal-input"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              setCandidates([]);
            }}
            onKeyDown={onKeyDown}
            onFocus={() => void loadCommands()}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            aria-describedby={`${inputId}-hint`}
          />
        </div>
        <p id={`${inputId}-hint`} className="visually-hidden">
          Type a command and press Enter. Type help to list commands. Press
          slash anywhere on the page to focus this prompt.
        </p>
      </div>
    </section>
  );
}

function Lines({
  lines,
  onRun,
}: {
  lines: Line[];
  onRun: (command: string) => void;
}) {
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? [];
    if (isBannerLine(line)) {
      // Consecutive banner rows are drawn together as one picture.
      const rows: Line[] = [];
      while (i < lines.length && isBannerLine(lines[i] ?? [])) {
        rows.push(lines[i] ?? []);
        i++;
      }
      i--;
      out.push(<Banner key={i} rows={rows} />);
      continue;
    }
    const hang = hangingIndent(line);
    const isBullet = line[0]?.text === "  - ";
    out.push(
      <div
        key={i}
        className={
          hang === null
            ? "terminal-line"
            : isBullet
              ? "terminal-line terminal-line--hang terminal-line--bullet"
              : "terminal-line terminal-line--hang"
        }
        style={
          hang === null ? undefined : ({ "--hang": hang } as CSSProperties)
        }
      >
        {line.length === 0
          ? " "
          : line.map((segment, j) => (
              <Seg key={j} segment={segment} onRun={onRun} />
            ))}
      </div>,
    );
  }
  return out;
}

/**
 * Block lettering as vector art: one cell per character, filled blocks and
 * box-drawing strokes, so it lines up exactly in any font and scales with
 * the window. The text itself is there for screen readers.
 */
function Banner({ rows }: { rows: Line[] }) {
  const art = bannerArt(rows.map((r) => r.map((s) => s.text).join("")));
  const alt = rows.flat().find((s) => s.alt)?.alt;
  return (
    <div className="terminal-line terminal-banner">
      <svg
        className="t-banner"
        viewBox={`0 0 ${art.cols * CELL_W} ${art.rows * CELL_H}`}
        style={{ "--banner-cols": art.cols } as CSSProperties}
        aria-hidden="true"
        focusable="false"
      >
        <path d={art.fill} fill="currentColor" />
        <path
          d={art.stroke}
          fill="none"
          stroke="currentColor"
          strokeWidth={BANNER_STROKE}
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      </svg>
      {alt ? <span className="visually-hidden">{alt}</span> : null}
    </div>
  );
}

function Seg({
  segment,
  onRun,
}: {
  segment: Segment;
  onRun: (command: string) => void;
}) {
  const className = segment.tone ? `t-${segment.tone}` : undefined;
  if (segment.href) {
    const samePage = segment.href.startsWith("#");
    return (
      <a
        className="t-link"
        href={segment.href}
        {...(samePage ? {} : { target: "_blank", rel: "noopener noreferrer" })}
      >
        {segment.text}
      </a>
    );
  }
  if (segment.cmd) {
    const command = segment.cmd;
    return (
      <button
        type="button"
        className={segment.tone ? `t-cmd t-${segment.tone}` : "t-cmd"}
        onClick={(event) => {
          event.stopPropagation();
          onRun(command);
        }}
      >
        {segment.text}
      </button>
    );
  }
  return <span className={className}>{segment.text}</span>;
}
