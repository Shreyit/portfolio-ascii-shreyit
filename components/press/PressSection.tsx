import styles from "./press.module.css";
import { OPENING_LINE, PRESS_QA } from "./qa";
import { compose, gridToHtml, RESTING_STATE } from "./scene";
import { ANSWER_WIDTH, wrap } from "./bubble";
import { AnswerBubble, INK_CLASSES, LowerThird, StageView } from "./StageView";
import { PressIsland } from "./PressIsland";

/**
 * The press conference: an ASCII stage (speaker at a desk, a press pen of
 * journalists) plus a plain transcript of every canned question. The resting
 * frame is server-rendered and readable without JavaScript; the interactive
 * stage loads when the section scrolls into view.
 */
export function PressSection() {
  const rows = gridToHtml(compose(RESTING_STATE), INK_CLASSES);
  return (
    <section
      id="press"
      className={styles.section}
      aria-labelledby="press-heading"
    >
      <div className={styles.inner}>
        <div className={styles.head}>
          <h2 id="press-heading" className={styles.title}>
            Press conference
          </h2>
          <p className={styles.hint}>
            click a journalist to take a question · ask your own below · click
            the name for applause
          </p>
        </div>
        <p className={styles.srOnly}>
          An ASCII-art press conference: Shreyit Sinha sits at a desk of
          microphones under a giant outlined name, facing a crowd of
          journalists. Each journalist button asks one question; the answer is
          read out below. The full transcript follows the stage.
        </p>

        <PressIsland>
          <StageView
            rows={rows}
            liveSeconds={0}
            dotOn
            bubbles={
              <AnswerBubble
                label="SHREYIT:"
                lines={wrap(OPENING_LINE, ANSWER_WIDTH)}
                width={ANSWER_WIDTH}
              />
            }
          />
          <LowerThird topic="opening remarks" />
          <p className={styles.askMeta}>
            The live Q&amp;A (and the ask box) loads with JavaScript; every
            canned answer is in the transcript below.
          </p>
        </PressIsland>

        <details className={styles.transcript}>
          <summary>Transcript: {PRESS_QA.length} questions, answered</summary>
          <ol className={styles.qaList}>
            {PRESS_QA.map((qa) => (
              <li key={qa.id} className={styles.qaItem}>
                <p className={styles.qaQ}>Q: {qa.question}</p>
                <p className={styles.qaA}>A: {qa.answer}</p>
              </li>
            ))}
          </ol>
        </details>
      </div>
    </section>
  );
}
