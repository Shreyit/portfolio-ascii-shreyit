import { gsap } from "./gsap-setup";
import { SCRAMBLE_RADIUS_PX, scrambleDuration } from "./scramble-math";

const SELECTOR = "[data-scramble]";
const GLYPHS = ".:/-=+*#";
const FINE_POINTER = "(hover: hover) and (pointer: fine)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

type SplitTextPlugin = (typeof import("./text-plugins"))["SplitText"];

// This module is itself lazily imported after idle, so the plugins (and the
// plumbing below) stay out of the first-load bundle.
let splitTextPromise: Promise<SplitTextPlugin> | null = null;

function loadSplitText(): Promise<SplitTextPlugin> {
  if (!splitTextPromise) {
    splitTextPromise = import("./text-plugins").then(
      ({ SplitText }) => SplitText,
    );
  }
  return splitTextPromise;
}

interface ScrambleChar {
  el: HTMLElement;
  text: string;
  /** Centre relative to the block, so scrolling never invalidates it. */
  x: number;
  y: number;
}

interface Target {
  el: HTMLElement;
  /** Visually hidden copy of the real text; the split block is aria-hidden. */
  sr: HTMLElement;
  split: { revert(): void } | null;
  chars: ScrambleChar[];
  tweens: Map<HTMLElement, gsap.core.Tween>;
}

/**
 * Tom-Miller-style cursor scramble: SplitText breaks `[data-scramble]` blocks
 * into characters, and characters near the pointer churn through glyphs with
 * ScrambleText before settling. Mouse/trackpad only; touch and reduced motion
 * keep the plain text. The plugins are imported lazily so they stay out of the
 * first-load bundle. Returns a cleanup that reverts the split.
 */
export async function startTextScramble(): Promise<() => void> {
  if (typeof window === "undefined") return () => {};
  if (
    window.matchMedia(REDUCED_MOTION).matches ||
    !window.matchMedia(FINE_POINTER).matches
  ) {
    return () => {};
  }

  const SplitText = await loadSplitText();
  const blocks = Array.from(document.querySelectorAll<HTMLElement>(SELECTOR));
  if (blocks.length === 0) return () => {};

  const targets = new Map<HTMLElement, Target>();

  for (const el of blocks) {
    // Keep the real copy in the accessibility tree; only the visual split is
    // hidden, so a screen reader gets one clean sentence.
    const sr = document.createElement("span");
    sr.className = "visually-hidden";
    sr.textContent = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    el.before(sr);

    const target: Target = {
      el,
      sr,
      split: null,
      chars: [],
      tweens: new Map(),
    };
    targets.set(el, target);

    const rebuild = (split: { chars: Element[] }) => {
      // Each auto-split (resize, late font load) replaces the old char nodes.
      for (const tween of target.tweens.values()) tween.kill();
      target.tweens.clear();
      const box = el.getBoundingClientRect();
      const chars: ScrambleChar[] = [];
      for (const node of split.chars) {
        if (!(node instanceof HTMLElement)) continue;
        const text = node.textContent ?? "";
        if (text.trim() === "") continue;
        const r = node.getBoundingClientRect();
        chars.push({
          el: node,
          text,
          x: r.left + r.width / 2 - box.left,
          y: r.top + r.height / 2 - box.top,
        });
      }
      target.chars = chars;
    };

    target.split = SplitText.create(el, {
      type: "words,chars",
      charsClass: "scramble-char",
      aria: "hidden",
      autoSplit: true,
      onSplit: (split) => {
        target.split = split;
        rebuild(split);
      },
    });
  }

  const radiusSq = SCRAMBLE_RADIUS_PX * SCRAMBLE_RADIUS_PX;
  let pending: PointerEvent | null = null;
  let raf = 0;

  const scrambleChar = (
    target: Target,
    char: ScrambleChar,
    distance: number,
  ) => {
    const tween = gsap.to(char.el, {
      duration: scrambleDuration(distance),
      ease: "none",
      scrambleText: {
        text: char.text,
        chars: GLYPHS,
        speed: 0.4,
        tweenLength: false,
      },
      onComplete: () => {
        char.el.textContent = char.text;
        target.tweens.delete(char.el);
      },
    });
    target.tweens.set(char.el, tween);
  };

  const process = () => {
    raf = 0;
    const event = pending;
    pending = null;
    if (!event) return;
    const node = event.target;
    const block =
      node instanceof Element ? node.closest<HTMLElement>(SELECTOR) : null;
    if (!block) return;
    const target = targets.get(block);
    if (!target || target.chars.length === 0) return;

    const box = block.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    for (const char of target.chars) {
      if (target.tweens.has(char.el)) continue;
      const dx = char.x - x;
      const dy = char.y - y;
      const distSq = dx * dx + dy * dy;
      if (distSq > radiusSq) continue;
      scrambleChar(target, char, Math.sqrt(distSq));
    }
  };

  // At most once per frame: pointer events can outpace the display.
  const onMove = (event: PointerEvent) => {
    pending = event;
    if (!raf) raf = requestAnimationFrame(process);
  };
  document.addEventListener("pointermove", onMove, { passive: true });

  return () => {
    document.removeEventListener("pointermove", onMove);
    cancelAnimationFrame(raf);
    for (const target of targets.values()) {
      for (const tween of target.tweens.values()) tween.kill();
      target.tweens.clear();
      target.split?.revert();
      target.sr.remove();
    }
    targets.clear();
  };
}
