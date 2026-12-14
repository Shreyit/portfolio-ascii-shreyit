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
import { AsciiCanvas } from "@/components/ascii/AsciiCanvas";
import { EXTRA_BASE } from "@/components/ascii/engine/palette";
import { PaletteLut } from "@/components/ascii/engine/image-modes";
import {
  AVATAR_PALETTE,
  loadAvatarBitmaps,
} from "@/components/hero/avatar-frames";
import { useReducedMotion } from "@/lib/motion/use-reduced-motion";
import type { Sfx, SfxOptions } from "@/lib/sound/engine";
import { loadedSound, loadSound, soundPreference } from "@/lib/sound/lazy";
import styles from "./press.module.css";
import {
  FALLBACK_ANSWER,
  MAX_QUESTION_CHARS,
  MAX_VOICE_CHARS,
  OPENING_LINE,
  PRESS_QA,
} from "./qa";
import { CROWD, INTERACTIVE, type Journalist } from "./crowd";
import {
  createPressScene,
  createPressInput,
  WORDMARK_CELLS,
  type Feed,
  type StageAvatar,
} from "./stage-scene";
import {
  AVATAR_CROP,
  STAGE_COLS,
  STAGE_NARROW_COLS,
  STAGE_ROWS,
  type Box,
} from "./stage-layout";
import { stageColors } from "./stage-palette";
import { bugText } from "./scene";
import {
  ANSWER_WIDTH,
  QUESTION_WIDTH,
  charCount,
  reveal,
  wrap,
} from "./bubble";
import { AnswerBubble, LowerThird, QuestionBubble } from "./StageView";

const APPLAUSE_MS = 2600;
const QUESTION_BEAT_MS = 650;
const TYPE_MS = 26;
const VOICE_WAIT_MS = 6000;
const EDGE = (STAGE_COLS - STAGE_NARROW_COLS) / 2;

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

/** Plays a sound effect, loading the audio engine on first use. */
function sfx(kind: Sfx, opts?: SfxOptions) {
  void loadSound().then((s) => s.sfx(kind, opts));
}

/** CSS custom property → #rrggbb, or null. */
function readVar(name: string): string | null {
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : null;
}

/** Position of a cell box over the stage, as percentages. */
function boxStyle(b: Box): CSSProperties {
  return {
    left: `${(b.x / STAGE_COLS) * 100}%`,
    top: `${(b.y / STAGE_ROWS) * 100}%`,
    width: `${(b.w / STAGE_COLS) * 100}%`,
    height: `${(b.h / STAGE_ROWS) * 100}%`,
  };
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

export default function PressStage() {
  const reduced = useReducedMotion();
  const soundOn = useSyncExternalStore(
    soundPreference.subscribe,
    soundPreference.getSnapshot,
    soundPreference.getServerSnapshot,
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
  const [applauseAt, setApplauseAt] = useState(-Infinity);
  const [speaking, setSpeaking] = useState(false);
  const [draft, setDraft] = useState("");
  const [feed, setFeed] = useState<Feed>("blocks");

  // --- canvas stage ------------------------------------------------------

  // The scene reads this object every frame; React only writes to it.
  const input = useRef(createPressInput()).current;
  const avatarRef = useRef<StageAvatar | null>(null);
  const [palette] = useState(() => stageColors(AVATAR_PALETTE, readVar));

  useEffect(() => {
    let cancelled = false;
    void loadAvatarBitmaps().then((frames) => {
      if (cancelled) return;
      const lut = new PaletteLut(palette.avatar, EXTRA_BASE);
      // Head and shoulders only: the top of each frame, without copying.
      const crop = frames.map((outfit) =>
        outfit.map((bmp) => {
          const height = Math.round(bmp.height * AVATAR_CROP);
          return {
            width: bmp.width,
            height,
            data: bmp.data.subarray(0, bmp.width * height * 4),
          };
        }),
      );
      avatarRef.current = { frames: crop, lut };
    });
    return () => {
      cancelled = true;
    };
  }, [palette]);

  const scene = useCallback(
    () =>
      createPressScene(input, {
        avatar: () => avatarRef.current,
        onFlash: (j) =>
          loadedSound()?.sfx("shutter", { pan: j.pan, intensity: 0.18 }),
      }),
    [input],
  );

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

  const applauding = now - applauseAt < APPLAUSE_MS;
  const typedTotal = beat.answer ? beat.answer.length : 0;
  const typing =
    !reduced &&
    beat.answer !== null &&
    (now - beat.answerAt) / beat.msPerChar < typedTotal;
  const busy = applauding || speaking || typing || beat.answer === null;
  const interval = reduced ? 1000 : busy ? 70 : 500;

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
      soundPreference.subscribe(() => {
        if (!soundPreference.getSnapshot()) stopVoice();
      }),
    [stopVoice],
  );

  /** Fetches the spoken answer; resolves to its duration (s) or null. */
  const loadVoice = useCallback(
    async (text: string, signal: AbortSignal): Promise<number | null> => {
      const audio = audioRef.current;
      if (!audio || !soundPreference.getSnapshot()) return null;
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
      const pending = soundOn ? loadVoice(answer, signal) : null;
      const voice = pending
        ? await Promise.race([
            pending,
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
      } else if (pending && audio) {
        // Long answers can take Sarvam longer than the stage holds the
        // answer: speak it when it lands, if it is still on stage.
        void pending.then((late) => {
          if (
            late === null ||
            signal.aborted ||
            seqRef.current !== seq ||
            !soundPreference.getSnapshot()
          ) {
            return;
          }
          audio.currentTime = 0;
          void audio.play().catch(() => setSpeaking(false));
        });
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

  const flash = useCallback(
    (ids: number[]) => {
      if (!reduced) input.flashQueue.push(...ids);
    },
    [input, reduced],
  );

  // --- actions ---------------------------------------------------------------

  const askJournalist = useCallback(
    (j: Journalist) => {
      const qa = PRESS_QA[j.qa];
      if (!qa) return;
      sfx("shutter", { pan: j.pan, intensity: 0.5 });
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
      sfx("click", { intensity: 0.4 });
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

  /** Applause: confetti, flashes, and the speaker changes outfit. */
  const applaud = useCallback(() => {
    const at = performance.now();
    sfx("applause", { intensity: 0.8 });
    setApplauseAt(at);
    setNow(at);
    input.applause += 1;
    input.applauseSeed = Math.floor(Math.random() * 1e9);
    input.outfit = input.outfit === 0 ? 1 : 0;
    const cams = CROWD.filter((p) => p.prop === "cam").sort(
      () => Math.random() - 0.5,
    );
    flash(cams.slice(0, 5).map((p) => p.id));
  }, [flash, input]);

  const toggleFeed = useCallback(() => {
    sfx("click", { intensity: 0.3 });
    setFeed((f) => (f === "blocks" ? "braille" : "blocks"));
  }, []);

  // --- frame -----------------------------------------------------------------

  const asking =
    beat.asker.kind === "journalist" ? beat.asker.journalist : null;
  const thinking = beat.answer === null;

  // Hand the scene this render's state (it polls the object every frame).
  useEffect(() => {
    input.reduced = reduced;
    input.look = asking ? asking.pan : null;
    input.asking = asking ? asking.id : null;
    input.hover = hover;
    input.speaking = speaking || typing;
    input.feed = feed;
  });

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
            ((beat.asker.journalist.box.x + beat.asker.journalist.box.w / 2) /
              STAGE_COLS) *
            100,
          bottom:
            ((STAGE_ROWS - beat.asker.journalist.box.y + 0.5) / STAGE_ROWS) *
            100,
        }
      : { x: 42, bottom: 2 };

  const waiting = beat.asker.kind === "you" && thinking;
  const dotOn = reduced || Math.floor(now / 700) % 2 === 0;

  return (
    <div ref={rootRef}>
      <div className={styles.stageWrap}>
        <div className={styles.bugBar}>
          <span className={styles.bug} aria-hidden="true">
            <span className={dotOn ? styles.dot : styles.dotOff} />{" "}
            {bugText(now / 1000)}
          </span>
          <button
            type="button"
            className={styles.camButton}
            aria-pressed={feed === "braille"}
            onClick={toggleFeed}
          >
            {feed === "blocks" ? "CAM 1" : "CAM 2 · TV"}{" "}
            <span className={styles.recDot} /> REC
            <span className={styles.srOnly}> (TV feed camera)</span>
          </button>
        </div>
        <div className={styles.liveBox}>
          <AsciiCanvas
            scene={scene}
            cols={STAGE_COLS}
            rows={STAGE_ROWS}
            fps={30}
            minFontPx={1}
            label="Shreyit Sinha at a press-conference desk of flagged microphones, under a lit SHREYIT sign, facing rows of journalists with cameras, phones and notebooks."
            className={`${styles.liveArt} night-stage`}
            localPalette
            extraColors={palette.colors}
            placeholder=""
            keepWhenReduced
          />
          <button
            type="button"
            className={`${styles.hit} ${styles.wordHit}`}
            style={boxStyle(WORDMARK_CELLS)}
            aria-label="Applaud Shreyit Sinha"
            onClick={applaud}
          />
          {INTERACTIVE.map((j) => {
            const qa = PRESS_QA[j.qa];
            if (!qa) return null;
            const edge =
              j.box.x < EDGE || j.box.x + j.box.w > STAGE_COLS - EDGE;
            return (
              <button
                key={j.id}
                type="button"
                data-journalist={j.id}
                data-depth={j.depth}
                className={`${styles.hit} ${edge ? styles.edge : ""}`}
                style={boxStyle(j.box)}
                aria-label={`Journalist from ${j.outlet} asks: ${qa.question}`}
                data-asking={asking?.id === j.id ? "" : undefined}
                onClick={() => askJournalist(j)}
                onPointerEnter={() => {
                  setHover(j.id);
                  if (j.prop === "cam") flash([j.id]);
                }}
                onPointerLeave={() => setHover((h) => (h === j.id ? null : h))}
                onFocus={() => setHover(j.id)}
                onBlur={() => setHover((h) => (h === j.id ? null : h))}
              />
            );
          })}
        </div>
        <div className={`${styles.bubbles} ${styles.liveBubbles}`}>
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
        </div>
      </div>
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
