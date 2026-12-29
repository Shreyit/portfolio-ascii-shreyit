/** Public path of the one-page résumé (served from public/). */
export const RESUME_PDF = "/Shreyit_Sinha_Resume.pdf";

/** Suggested filename when the PDF is downloaded. */
export const RESUME_DOWNLOAD_NAME = "Shreyit_Sinha_Resume.pdf";

export const RESUME_PAGES = 1;

/** When the PDF was last regenerated ("Mon YYYY"). */
export const RESUME_UPDATED = "Dec 2026";

/**
 * File size as shown to visitors (e.g. "212 KB"). Null until the PDF is
 * actually in public/, so the meta line never quotes a made-up size.
 */
export const RESUME_SIZE: string | null = "237 KB";

/** "PDF · 1 page · <size> · updated Dec 2026" (size skipped while unknown). */
export function resumeMetaLine(): string {
  return [
    "PDF",
    `${RESUME_PAGES} page${RESUME_PAGES === 1 ? "" : "s"}`,
    RESUME_SIZE,
    `updated ${RESUME_UPDATED}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
