import type { CSSProperties } from "react";
import {
  education,
  experience,
  extracurriculars,
  profile,
  projects,
  research,
  skills,
} from "@/content";
import {
  RECEIPT_NUMBER,
  barcode,
  barcodeDigits,
  buildReceiptRows,
  buildResumePage,
  type ResumeFacts,
} from "./receipt-data";
import {
  RESUME_DOWNLOAD_NAME,
  RESUME_PDF,
  resumeMetaLine,
} from "./resume-file";
import { ReceiptIsland } from "./ReceiptIsland";
import styles from "./receipt.module.css";

/** Printer art is 46 columns wide; the paper leaves through a 40-column slot. */
const W = 46;
const TRAY = 30;
const RAIL = 38;

const sp = (n: number) => " ".repeat(Math.max(0, n));

/**
 * Plain ASCII only: the site's JetBrains Mono is subset to Latin, so
 * box-drawing glyphs would fall back to a font with other advance widths and
 * break the frame. Every row is exactly W columns.
 */
function PrinterArt() {
  const trayPad = (W - TRAY) / 2;
  const label = "SS · INKJET 2027";
  // "| " + label + gap + led + " " + status(8) + " |"
  const gap = W - 2 - label.length - 1 - 1 - 8 - 2;
  const keys = "[] [] [#]";
  return (
    <pre className={styles.printer} aria-hidden="true" data-printer-art>
      {`${sp(trayPad)}.${"-".repeat(TRAY - 2)}.${sp(trayPad)}\n`}
      {sp(trayPad)}|<span className={styles.stack}>{":".repeat(TRAY - 2)}</span>
      |{sp(trayPad)}
      {"\n"}
      {`.${"-".repeat(trayPad - 1)}'${"-".repeat(TRAY - 2)}'${"-".repeat(trayPad - 1)}.\n`}
      {"| "}
      <span className={styles.brand}>{label}</span>
      {sp(gap)}
      <span className={styles.led}> </span>{" "}
      <span className={styles.status}>
        <span className={styles.ready}>READY{sp(3)}</span>
        <span className={styles.busy}>PRINTING</span>
      </span>
      {" |\n"}
      {`|${sp(W - 2)}|\n`}
      {"|  ["}
      <span className={styles.rail}>
        {"=".repeat(RAIL)}
        <span className={styles.head} />
      </span>
      {"]  |\n"}
      {"|  "}
      <span className={styles.keys}>{keys}</span>
      {sp(W - 3 - keys.length - 5)}
      <span className={styles.keys}>( )</span>
      {" |\n"}
      {`|${"=".repeat(W - 2)}|\n`}
      {`'--+${"-".repeat(W - 8)}+--'`}
    </pre>
  );
}

export function ReceiptSection() {
  const facts: ResumeFacts = {
    profile,
    education,
    experience,
    projects,
    research,
    skills,
    extracurriculars,
  };
  const page = buildResumePage(facts);
  const rows = buildReceiptRows(facts);
  const bars = barcode(profile.name);
  const meta = resumeMetaLine();
  const style = { "--accent": "var(--tone-amber)" } as CSSProperties;

  return (
    <section
      id="resume"
      aria-labelledby="resume-heading"
      className={styles.section}
      style={style}
    >
      <p className={styles.eyebrow} aria-hidden="true">
        ~/resume $ lp -n 1 resume.pdf
      </p>
      <h2 id="resume-heading" className={styles.title}>
        The one-page <span className={styles.pixel}>printout.</span>
      </h2>
      <p className={styles.intro}>
        Everything on one sheet, fed out of a very small inkjet. Hover the page
        for a closer look, or take the receipt for the short version.
      </p>

      <ReceiptIsland className={styles.stage} lines={page.length}>
        <div className={styles.left} data-left>
          <PrinterArt />
          <div className={styles.slot}>
            <a
              className={styles.paper}
              href={RESUME_PDF}
              target="_blank"
              rel="noopener"
              data-paper
            >
              {/* The miniature is decoration; the link is named by this
                  label alone (a visible-text/name mismatch otherwise). */}
              <span className="visually-hidden">
                Preview the one-page résumé (PDF, opens in a new tab)
              </span>
              <pre className={styles.page} data-page aria-hidden="true">
                {page.map((line, i) => (
                  <span
                    key={i}
                    className={i === 0 ? styles.pageName : undefined}
                  >
                    {line || " "}
                    {"\n"}
                  </span>
                ))}
              </pre>
              <span className={styles.tap} aria-hidden="true">
                tap to preview
              </span>
            </a>
          </div>
        </div>

        <div className={styles.right}>
          <div className={styles.till} aria-hidden="true">
            <span>TILL 01</span>
            <span className={styles.slit} />
            <span>RCPT</span>
          </div>
          <div className={styles.tear}>
            <article
              className={styles.receipt}
              aria-label="Résumé at a glance"
              data-receipt
            >
              <header className={styles.rHead}>
                <p className={styles.rName}>{profile.name.toUpperCase()}</p>
                <p className={styles.rSub}>
                  résumé · receipt #{RECEIPT_NUMBER}
                </p>
              </header>
              <p className={styles.rule} aria-hidden="true">
                {"- ".repeat(40)}
              </p>
              <dl className={styles.rows}>
                {rows.map((row) => (
                  <div key={row.label} className={styles.row}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
              <p className={styles.rule} aria-hidden="true">
                {"= ".repeat(40)}
              </p>
              <dl className={styles.rows}>
                <div className={`${styles.row} ${styles.total}`}>
                  <dt>TOTAL</dt>
                  <dd>ready to ship ✓</dd>
                </div>
              </dl>
              <div className={styles.barcode} aria-hidden="true">
                <span data-barcode>{bars}</span>
                <span>{bars}</span>
                <span>{bars}</span>
              </div>
              <p className={styles.digits} aria-hidden="true">
                {barcodeDigits(profile.name)}
              </p>
              <p className={styles.thanks}>THANK YOU FOR READING</p>
            </article>
          </div>

          <div className={styles.actions}>
            <a
              className={styles.button}
              href={RESUME_PDF}
              target="_blank"
              rel="noopener"
            >
              Preview
            </a>
            <a
              className={`${styles.button} ${styles.primary}`}
              href={RESUME_PDF}
              download={RESUME_DOWNLOAD_NAME}
            >
              Download PDF
            </a>
            <button
              type="button"
              className={`${styles.button} ${styles.ghost}`}
              data-print-receipt
              hidden
            >
              Print receipt
            </button>
          </div>
          <p className={styles.meta}>{meta}</p>
        </div>
      </ReceiptIsland>
    </section>
  );
}
