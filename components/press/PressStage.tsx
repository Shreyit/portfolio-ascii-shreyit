"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FormEvent,
} from "react";
import { sound } from "@/lib/sound/engine";
import { useReducedMotion } from "@/lib/motion/use-reduced-motion";
import styles from "./press.module.css";
import {
  FALLBACK_ANSWER,
  MAX_QUESTION_CHARS,
  MAX_VOICE_CHARS,
  OPENING_LINE,
  PRESS_QA,
} from "./qa";
import {
  COLS,
  CROWD,
  INTERACTIVE,
  NARROW_COLS,
  ROWS,
  WORDMARK_BOX,
  compose,
  confettiAt,
  gridToHtml,
  type Journalist,
  type StageState,
} from "./scene";
import {
  ANSWER_WIDTH,
  QUESTION_WIDTH,
  charCount,
  reveal,
  wrap,
} from "./bubble";
import {
  AnswerBubble,
  INK_CLASSES,
  LowerThird,
  QuestionBubble,
  StageView,
} from "./StageView";

const APPLAUSE_MS = 2600;
const FLASH_MS = 260;
const QUESTION_BEAT_MS = 650;
const TYPE_MS = 26;
const VOICE_WAIT_MS = 4500;
const EDGE = (COLS - NARROW_COLS) / 2;

type Asker =
  | { kind: "journalist"; journalist: Journalist }
  | { kind: "you" }
  | { kind: "opening" };

interface Beat {
  seq: number;
  asker: Asker;
  question: string;
  topic: string;
  /** null while the speaker is thinking. */
  answer: string | null;
  /** performance.now() when the answer started typing. */
  answerAt: number;
  msPerChar: number;
}

interface Flash {
  id: number;
  until: number;
}

const OPENING: Beat = {
  seq: 0,
  asker: { kind: "opening" },
  question: "",
  topic: "opening remarks",
  answer: OPENING_LINE,
  answerAt: -Infinity,
  msPerChar: TYPE_MS,
};

function subscribeVisibility(cb: () => void) {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
}

function shortTopic(question: string): string {
  const q = question.trim().replace(/\s+/g, " ");
  return q.length > 48 ? `${q.slice(0, 45)}...` : q;
}

/** Trim to the voice limit at a sentence or word boundary. */
function voiceText(text: string): string {
  if (text.length <= MAX_VOICE_CHARS) return text;
  const cut = text.slice(0, MAX_VOICE_CHARS);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "));
  if (stop > 80) return cut.slice(0, stop + 1);
  return cut.slice(0, cut.lastIndexOf(" ")).trim();
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

export default function PressStage() {
  const reduced = useReducedMotion();
  const soundOn = useSyncExternalStore(
    sound.subscribe,
    sound.getSnapshot,
    () => false,
  );
  const pageVisible = useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === "visible",
    () => true,
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const urlRef = useRef<string | null>(null);

  const [now, setNow] = useState(() => performance.now());
  const [inView, setInView] = useState(true);
  const [beat, setBeat] = useState<Beat>(OPENING);
  const [hover, setHover] = useState<number | null>(null);
  const [flashes, setFlashes] = useState<Flash[]>([]);
  const [applause, setApplause] = useState<{ at: number; seed: number }>({
    at: -Infinity,
    seed: 1,
  });
  const [speaking, setSpeaking] = useState(false);
  const [draft, setDraft] = useState("");

  // --- clock -------------------------------------------------------------

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      setInView(entries.some((e) => e.isIntersecting));
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const applauding = now - applause.at < APPLAUSE_MS;
  const typedTotal = beat.answer ? beat.answer.length : 0;
  const typing =
    !reduced &&
    beat.answer !== null &&
    (now - beat.answerAt) / beat.msPerChar < typedTotal;
  const busy =
    applauding ||
    speaking ||
    typing ||
    beat.answer === null ||
    flashes.some((f) => f.until > now);
  const interval = reduced ? 1000 : busy ? 70 : 240;

  useEffect(() => {
    if (!inView || !pageVisible) return;
    const id = window.setInterval(() => setNow(performance.now()), interval);
    return () => window.clearInterval(id);
  }, [inView, pageVisible, interval]);

  // --- audio ---------------------------------------------------------------

  const stopVoice = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setSpeaking(false);
  }, []);

  useEffect(() => stopVoice, [stopVoice]);

  // Muting mid-answer silences the voice straight away.
  useEffect(
    () =>
      sound.subscribe(() => {
        if (!sound.enabled) stopVoice();
      }),
    [stopVoice],
  );

  /** Fetches the spoken answer; resolves to its duration (s) or null. */
  const loadVoice = useCallback(
    async (text: string, signal: AbortSignal): Promise<number | null> => {
      const audio = audioRef.current;
      if (!audio || !sound.enabled) return null;
      try {
        const res = await fetch("/api/voice", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: voiceText(text) }),
          signal,
        });
        if (!res.ok) return null;
        const blob = await res.blob();
        if (signal.aborted) return null;
        const url = URL.createObjectURL(blob);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url;
        audio.src = url;
        return await new Promise<number | null>((resolve) => {
          const done = () => {
            audio.removeEventListener("loadedmetadata", done);
            audio.removeEventListener("error", fail);
            resolve(Number.isFinite(audio.duration) ? audio.duration : null);
          };
          const fail = () => {
            audio.removeEventListener("loadedmetadata", done);
            audio.removeEventListener("error", fail);
            resolve(null);
          };
          audio.addEventListener("loadedmetadata", done);
          audio.addEventListener("error", fail);
          setTimeout(fail, 3000);
        });
      } catch {
        return null;
      }
    },
    [],
  );

  /** Starts the answer once the question has landed (and the voice, if any). */
  const deliver = useCallback(
    async (
      seq: number,
      answer: string,
      earliest: number,
      signal: AbortSignal,
    ) => {
      const voice = soundOn
        ? await Promise.race([
            loadVoice(answer, signal),
            sleep(VOICE_WAIT_MS).then(() => null),
          ])
        : null;
      await sleep(earliest - performance.now());
      if (seqRef.current !== seq) return;
      const len = Math.max(1, answer.length);
      const msPerChar = voice
        ? Math.min(90, Math.max(18, (voice * 1000 * 0.9) / len))
        : TYPE_MS;
      setBeat((b) =>
        b.seq === seq
          ? { ...b, answer, answerAt: performance.now(), msPerChar }
          : b,
      );
      const audio = audioRef.current;
      if (voice && audio && !signal.aborted) {
        audio.currentTime = 0;
        void audio.play().catch(() => setSpeaking(false));
      }
    },
    [loadVoice, soundOn],
  );

  const startBeat = useCallback(
    (asker: Asker, question: string, topic: string) => {
      stopVoice();
      const seq = ++seqRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      setBeat({
        seq,
        asker,
        question,
        topic,
        answer: null,
        answerAt: 0,
        msPerChar: TYPE_MS,
      });
      setNow(performance.now());
      return { seq, signal: controller.signal };
    },
    [stopVoice],
  );

  const flash = useCallback((ids: number[], at = performance.now()) => {
    setFlashes((list) => [
      ...list.filter((f) => f.until > at),
      ...ids.map((id, i) => ({ id, until: at + FLASH_MS + i * 90 })),
    ]);
  }, []);

  // --- actions ---------------------------------------------------------------

  const askJournalist = useCallback(
    (j: Journalist) => {
      const qa = PRESS_QA[j.qa];
      if (!qa) return;
      sound.sfx("shutter", { pan: j.pan, intensity: 0.5 });
      const others = CROWD.filter(
        (p) => p.prop === "cam" && p.id !== j.id,
      ).sort(() => Math.random() - 0.5);
      flash([j.id, ...others.slice(0, 2).map((p) => p.id)]);
      const { seq, signal } = startBeat(
        { kind: "journalist", journalist: j },
        qa.question,
        qa.topic,
      );
      void deliver(
        seq,
        qa.answer,
        performance.now() + (reduced ? 0 : QUESTION_BEAT_MS),
        signal,
      );
    },
    [deliver, flash, reduced, startBeat],
  );

  const askOwn = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const question = draft.trim().slice(0, MAX_QUESTION_CHARS);
      if (!question) return;
      sound.sfx("click", { intensity: 0.4 });
      const { seq, signal } = startBeat(
        { kind: "you" },
        question,
        shortTopic(question),
      );
      setDraft("");
      let answer = FALLBACK_ANSWER;
      try {
        const res = await fetch("/api/talk", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question }),
          signal,
        });
        const data: unknown = await res.json().catch(() => null);
        if (
          data &&
          typeof data === "object" &&
          "answer" in data &&
          typeof data.answer === "string" &&
          data.answer.trim()
        ) {
          answer = data.answer.trim();
        }
      } catch {
        if (signal.aborted) return;
      }
      if (seqRef.current !== seq) return;
      void deliver(
        seq,
        answer,
        performance.now() + (reduced ? 0 : 200),
        signal,
      );
    },
    [deliver, draft, reduced, startBeat],
  );

  const applaud = useCallback(() => {
    const at = performance.now();
    sound.sfx("applause", { intensity: 0.8 });
    setApplause({ at, seed: Math.floor(Math.random() * 1e9) });
    setNow(at);
    const cams = CROWD.filter((p) => p.prop === "cam").sort(
      () => Math.random() - 0.5,
    );
    flash(
      cams.slice(0, 5).map((p) => p.id),
      at,
    );
  }, [flash]);

  // --- frame -----------------------------------------------------------------

  const asking =
    beat.asker.kind === "journalist" ? beat.asker.journalist : null;
  const thinking = beat.answer === null;
  const talking = speaking || typing;
  const talkFrames = [1, 2, 1, 0] as const;

  const state: StageState = {
    blink: !reduced && !applauding && now % 4300 < 170,
    mouth: thinking
      ? 3
      : talking && !reduced
        ? (talkFrames[Math.floor(now / 120) % 4] ?? 0)
        : applauding
          ? 1
          : 0,
    look: asking ? asking.pan : 0,
    wave: applauding
      ? reduced
        ? 0
        : ((Math.floor(now / 260) % 2) as 0 | 1)
      : null,
    happy: applauding,
    asking: asking ? asking.id : null,
    hover,
    flashes: flashes.filter((f) => f.until > now).map((f) => f.id),
    flutter: applauding && !reduced ? Math.floor(now / 140) : null,
    confetti:
      applauding && !reduced
        ? confettiAt(applause.seed, Math.floor((now - applause.at) / 70))
        : [],
    wordHot: applauding,
  };
  const stateKey = JSON.stringify(state);
  const rows = useMemo(
    () => gridToHtml(compose(JSON.parse(stateKey) as StageState), INK_CLASSES),
    [stateKey],
  );

  // --- bubbles -----------------------------------------------------------------

  const answerLines = useMemo(
    () => (beat.answer ? wrap(beat.answer, ANSWER_WIDTH) : []),
    [beat.answer],
  );
  const shownChars = reduced
    ? charCount(answerLines)
    : Math.max(0, Math.floor((now - beat.answerAt) / beat.msPerChar));
  const answerShown = beat.answer ? reveal(answerLines, shownChars) : ["..."];

  const questionLabel =
    beat.asker.kind === "journalist"
      ? `${beat.asker.journalist.outlet} asks:`
      : "YOU ask:";
  const questionAnchor =
    beat.asker.kind === "journalist"
      ? {
          x:
            ((beat.asker.journalist.x + beat.asker.journalist.w / 2) / COLS) *
            100,
          bottom: ((ROWS - beat.asker.journalist.y + 0.2) / ROWS) * 100,
        }
      : { x: 42, bottom: 2 };

  const bubbles = (
    <>
      {beat.asker.kind !== "opening" ? (
        <QuestionBubble
          label={questionLabel}
          lines={wrap(beat.question, QUESTION_WIDTH)}
          width={QUESTION_WIDTH}
          anchor={questionAnchor}
        />
      ) : null}
      <AnswerBubble
        label={thinking ? "SHREYIT (thinking):" : "SHREYIT:"}
        lines={answerShown}
        width={ANSWER_WIDTH}
      />
    </>
  );

  const overlay = (
    <>
      <button
        type="button"
        className={`${styles.hit} ${styles.wordHit}`}
        style={
          {
            "--x": String(WORDMARK_BOX.x),
            "--y": String(WORDMARK_BOX.y),
            "--w": String(WORDMARK_BOX.w),
            "--h": String(WORDMARK_BOX.h),
          } as CSSProperties
        }
        aria-label="Applaud Shreyit Sinha"
        onClick={applaud}
      />
      {INTERACTIVE.map((j) => {
        const qa = PRESS_QA[j.qa];
        if (!qa) return null;
        const edge = j.x < EDGE || j.x + j.w > COLS - EDGE;
        return (
          <button
            key={j.id}
            type="button"
            data-journalist={j.id}
            data-depth={j.depth}
            className={`${styles.hit} ${edge ? styles.edge : ""}`}
            style={
              {
                "--x": String(j.x),
                "--y": String(j.y),
                "--w": String(j.w),
                "--h": String(j.h),
              } as CSSProperties
            }
            aria-label={`Journalist from ${j.outlet} asks: ${qa.question}`}
            data-asking={asking?.id === j.id ? "" : undefined}
            onClick={() => askJournalist(j)}
            onPointerEnter={() => {
              setHover(j.id);
              if (j.prop === "cam" && !reduced) flash([j.id]);
            }}
            onPointerLeave={() => setHover((h) => (h === j.id ? null : h))}
            onFocus={() => setHover(j.id)}
            onBlur={() => setHover((h) => (h === j.id ? null : h))}
          />
        );
      })}
    </>
  );

  const waiting = beat.asker.kind === "you" && thinking;

  return (
    <div ref={rootRef}>
      <StageView
        rows={rows}
        liveSeconds={now / 1000}
        dotOn={reduced || Math.floor(now / 700) % 2 === 0}
        overlay={overlay}
        bubbles={bubbles}
      />
      <LowerThird topic={beat.topic} />

      {/* Screen readers get each exchange once, in full. */}
      <div className={styles.srOnly} aria-live="polite">
        {beat.asker.kind !== "opening" ? (
          <p>
            {beat.asker.kind === "journalist"
              ? `${beat.asker.journalist.outlet} asks: `
              : "You ask: "}
            {beat.question}
          </p>
        ) : null}
      </div>
      <p className={styles.srOnly} aria-live="polite" data-press-answer="">
        {beat.answer ?? ""}
      </p>

      <form className={styles.ask} onSubmit={askOwn}>
        <label className={styles.askLabel} htmlFor="press-ask">
          Ask your own question
        </label>
        <input
          id="press-ask"
          className={styles.askInput}
          type="text"
          name="question"
          value={draft}
          maxLength={MAX_QUESTION_CHARS}
          placeholder="ask your own question..."
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
        />
        <button
          type="submit"
          className={styles.askButton}
          disabled={waiting || !draft.trim()}
        >
          {waiting ? "on the mic..." : "ask"}
        </button>
        <p className={styles.askMeta}>
          {draft.length}/{MAX_QUESTION_CHARS} · answered live from the
          portfolio&apos;s own facts{soundOn ? " · voice on" : ""}
        </p>
      </form>

      <audio
        ref={audioRef}
        preload="auto"
        hidden
        onPlay={() => setSpeaking(true)}
        onPause={() => setSpeaking(false)}
        onEnded={() => setSpeaking(false)}
      />
    </div>
  );
}
