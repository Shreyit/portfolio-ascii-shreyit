import { sound } from "@/lib/sound/engine";

/** One platen step per printed line. */
const LINE_MS = 62;
/** Receipt steps (the till feeds in coarser jumps). */
const RECEIPT_STEPS = 18;
const RECEIPT_MS = 1300;
const ZOOM = 2.6;
const LENS = 168;

const REDUCE = "(prefers-reduced-motion: reduce)";
const FINE_HOVER = "(hover: hover) and (pointer: fine)";

/**
 * Runs the paper feed and the till, then wires the loupe. Returns a cleanup
 * that leaves everything printed.
 */
export function runPrinter(root: HTMLElement, lines: number): () => void {
  const timers: number[] = [];
  const later = (ms: number, fn: () => void) => {
    timers.push(window.setTimeout(fn, ms));
  };
  const finish = () => {
    root.dataset.print = "done";
  };

  const reduced = window.matchMedia(REDUCE).matches;
  if (reduced || root.dataset.print !== "armed") {
    finish();
  } else {
    const pageMs = lines * LINE_MS;
    root.style.setProperty("--feed-steps", String(lines));
    root.style.setProperty("--feed-ms", `${pageMs}ms`);
    root.style.setProperty("--rcpt-steps", String(RECEIPT_STEPS));
    root.style.setProperty("--rcpt-ms", `${RECEIPT_MS}ms`);
    root.dataset.print = "page";

    // A soft head tick every other line (the engine rate-limits faster ones).
    for (let i = 1; i < lines; i += 2) {
      later(i * LINE_MS, () =>
        sound.sfx("click", {
          pan: -0.35 + 0.15 * Math.sin(i / 2),
          intensity: 0.22,
        }),
      );
    }
    later(pageMs, () => {
      sound.sfx("shutter", { pan: -0.3, intensity: 0.3 });
      root.dataset.print = "receipt";
    });
    const step = RECEIPT_MS / RECEIPT_STEPS;
    for (let i = 2; i < RECEIPT_STEPS; i += 3) {
      later(pageMs + 120 + i * step, () =>
        sound.sfx("click", { pan: 0.4, intensity: 0.18 }),
      );
    }
    later(pageMs + 120 + RECEIPT_MS, () => {
      sound.sfx("chime", { pan: 0.35, intensity: 0.3 });
      finish();
    });
  }

  const unloupe = window.matchMedia(FINE_HOVER).matches
    ? attachLoupe(root)
    : attachFocusLoupe(root);

  return () => {
    for (const id of timers) window.clearTimeout(id);
    unloupe();
    finish();
  };
}

interface Lens {
  el: HTMLDivElement;
  page: HTMLElement;
  host: HTMLElement;
  show(x: number, y: number): void;
  hide(): void;
}

function makeLens(root: HTMLElement): Lens | null {
  const paper = root.querySelector<HTMLElement>("[data-paper]");
  const page = root.querySelector<HTMLElement>("[data-page]");
  const host = paper?.closest<HTMLElement>("[data-left]");
  if (!paper || !page || !host) return null;

  const el = document.createElement("div");
  el.dataset.loupe = "";
  el.setAttribute("aria-hidden", "true");
  el.style.setProperty("--lens", `${LENS}px`);
  host.appendChild(el);
  let clone: HTMLElement | null = null;

  const show = (x: number, y: number) => {
    const pageRect = page.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    if (!clone) {
      clone = page.cloneNode(true) as HTMLElement;
      clone.removeAttribute("data-page");
      el.appendChild(clone);
    }
    const style = getComputedStyle(page);
    clone.style.width = `${pageRect.width}px`;
    clone.style.fontSize = style.fontSize;
    clone.style.lineHeight = style.lineHeight;
    const r = LENS / 2;
    clone.style.transform = `translate(${r - x * ZOOM}px, ${r - y * ZOOM}px) scale(${ZOOM})`;
    el.style.left = `${pageRect.left - hostRect.left + x - r}px`;
    el.style.top = `${pageRect.top - hostRect.top + y - r}px`;
    el.dataset.on = "";
  };
  const hide = () => {
    delete el.dataset.on;
  };
  return { el, page, host, show, hide };
}

/** Desktop: a lens that follows the pointer over the printed page. */
function attachLoupe(root: HTMLElement): () => void {
  const lens = makeLens(root);
  if (!lens) return () => {};
  const { page } = lens;
  const move = (event: PointerEvent) => {
    if (root.dataset.print !== "done") return lens.hide();
    const rect = page.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return lens.hide();
    lens.show(x, y);
  };
  const leave = () => lens.hide();
  const detachFocus = attachFocusLoupe(root, lens);
  page.addEventListener("pointermove", move);
  page.addEventListener("pointerleave", leave);
  return () => {
    page.removeEventListener("pointermove", move);
    page.removeEventListener("pointerleave", leave);
    detachFocus();
    lens.el.remove();
  };
}

/** Keyboard: focusing the sheet parks the lens over the name block. */
function attachFocusLoupe(root: HTMLElement, existing?: Lens): () => void {
  const paper = root.querySelector<HTMLElement>("[data-paper]");
  const lens = existing ?? makeLens(root);
  if (!paper || !lens) return () => {};
  const focus = () => {
    if (!paper.matches(":focus-visible") || root.dataset.print !== "done") {
      return;
    }
    const rect = lens.page.getBoundingClientRect();
    lens.show(rect.width / 2, Math.min(rect.height / 2, 40));
  };
  const blur = () => lens.hide();
  paper.addEventListener("focus", focus);
  paper.addEventListener("blur", blur);
  return () => {
    paper.removeEventListener("focus", focus);
    paper.removeEventListener("blur", blur);
    if (!existing) lens.el.remove();
  };
}
