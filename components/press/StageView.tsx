// Presentational pieces shared by the server-rendered resting stage and the
// interactive client stage. No hooks, no browser APIs.
import type { CSSProperties, ReactNode } from "react";
import styles from "./press.module.css";
import { bugText, COLS, ROWS, type Ink } from "./scene";
import { answerRows, questionRows, type BubbleRow } from "./bubble";

export const INK_CLASSES: Record<Ink, string> = {
  word: styles.word ?? "",
  wordHot: styles.wordHot ?? "",
  hair: styles.hair ?? "",
  band: styles.band ?? "",
  cup: styles.cup ?? "",
  skin: styles.skin ?? "",
  eye: styles.eye ?? "",
  pupil: styles.pupil ?? "",
  shine: styles.shine ?? "",
  blush: styles.blush ?? "",
  mouth: styles.mouth ?? "",
  hood: styles.hood ?? "",
  hand: styles.hand ?? "",
  desk: styles.desk ?? "",
  plate: styles.plate ?? "",
  mic: styles.mic ?? "",
  micLabel: styles.micLabel ?? "",
  crowd: styles.crowd ?? "",
  flash: styles.flash ?? "",
  confetti: styles.confetti ?? "",
};

export function StageView({
  rows,
  liveSeconds,
  dotOn,
  overlay,
  bubbles,
}: {
  /** One HTML string per grid row (from gridToHtml). */
  rows: readonly string[];
  liveSeconds: number;
  dotOn: boolean;
  /** Hit targets positioned over the art. */
  overlay?: ReactNode;
  bubbles?: ReactNode;
}) {
  return (
    <div
      className={styles.stageWrap}
      style={
        {
          "--cols": String(COLS),
          "--rows": String(ROWS),
          "--visible": String(COLS),
        } as CSSProperties
      }
    >
      <div className={styles.bugBar} aria-hidden="true">
        <span className={styles.bug}>
          <span className={dotOn ? styles.dot : styles.dotOff} />{" "}
          {bugText(liveSeconds)}
        </span>
        <span className={styles.rec}>
          CAM 2 <span className={styles.recDot} /> REC
        </span>
      </div>
      <div className={styles.stage}>
        <pre className={styles.art} aria-hidden="true">
          {rows.map((html, i) => (
            <span
              key={i}
              className={styles.row}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          ))}
        </pre>
        {overlay}
      </div>
      <div className={styles.bubbles}>{bubbles}</div>
    </div>
  );
}

function BubbleText({
  rows,
  className,
  style,
}: {
  rows: readonly BubbleRow[];
  className: string;
  style?: CSSProperties;
}) {
  return (
    <pre className={className} style={style} aria-hidden="true">
      {rows.map((row, i) => (
        <span key={i} className={styles.bubbleRow}>
          <span className={styles.bubbleBorder}>{row.pre}</span>
          {row.text ? (
            <span className={row.label ? styles.who : undefined}>
              {row.text}
            </span>
          ) : null}
          {row.post ? (
            <span className={styles.bubbleBorder}>{row.post}</span>
          ) : null}
        </span>
      ))}
    </pre>
  );
}

export function QuestionBubble({
  label,
  lines,
  width,
  anchor,
}: {
  label: string;
  lines: readonly string[];
  width: number;
  /** Position over the stage, as percentages of its box. */
  anchor: { x: number; bottom: number };
}) {
  return (
    <BubbleText
      rows={questionRows(label, lines, width)}
      className={`${styles.bubble} ${styles.bubbleQ}`}
      style={
        {
          "--bx": `${anchor.x.toFixed(2)}%`,
          "--by": `${anchor.bottom.toFixed(2)}%`,
        } as CSSProperties
      }
    />
  );
}

export function AnswerBubble({
  label,
  lines,
  width,
}: {
  label: string;
  lines: readonly string[];
  width: number;
}) {
  return (
    <BubbleText
      rows={answerRows(label, lines, width)}
      className={`${styles.bubble} ${styles.bubbleA}`}
    />
  );
}

export function LowerThird({ topic }: { topic: string }) {
  return (
    <div className={styles.lower}>
      <span className={styles.lowerName}>SHREYIT SINHA</span>
      <span className={styles.lowerTopic}>
        <span className={styles.lowerRole}>analytics × sustainability</span>
        <span className={styles.lowerSep}>·</span>
        <b>ON:</b>
        <span className={styles.lowerOn}>{topic}</span>
      </span>
    </div>
  );
}
