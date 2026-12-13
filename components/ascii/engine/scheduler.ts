import { gsap } from "../../../lib/motion/gsap-setup";

export interface SchedulerJob {
  update(timeMs: number, dtMs: number): void;
  /** Frames per second for this job (default 30). */
  fps?: number;
}

export interface SchedulerHandle {
  pause(): void;
  resume(): void;
  dispose(): void;
}

interface JobEntry {
  job: SchedulerJob;
  paused: boolean;
  lastRunMs: number | null;
  errorLogged: boolean;
}

const DEFAULT_FPS = 30;
const MAX_DT_MS = 100;
/** A scroll this recent counts as "scrolling" (ms). */
const SCROLL_HOLD_MS = 180;
/** While scrolling, scenes run at this share of their frame rate... */
const SCROLL_FPS_SCALE = 0.5;
/** ...and at most this many redraw per frame, so their cost never stacks. */
const SCROLL_JOBS_PER_FRAME = 1;

export class Scheduler {
  private jobs = new Map<number, JobEntry>();
  /**
   * Global frame-rate multiplier (0..1], lowered by the quality governor
   * (lib/perf/governor.ts) on devices that cannot keep up.
   */
  fpsScale = 1;
  private nextId = 1;
  private tickerCallback: ((timeSeconds: number) => void) | null = null;
  /** performance.now() of the last scroll event; scrolling supplies the
   *  motion then, so scenes ease off and the page keeps 60 fps. */
  private lastScrollMs = -Infinity;
  private scrollListening = false;
  private readonly onScroll = () => {
    this.lastScrollMs = performance.now();
  };

  register(job: SchedulerJob): SchedulerHandle {
    const id = this.nextId;
    this.nextId += 1;

    this.jobs.set(id, {
      job,
      paused: false,
      lastRunMs: null,
      errorLogged: false,
    });
    if (!this.scrollListening && typeof window !== "undefined") {
      this.scrollListening = true;
      window.addEventListener("scroll", this.onScroll, { passive: true });
    }
    if (this.jobs.size === 1) {
      this.tickerCallback = (timeSeconds: number) => {
        this.tick(timeSeconds);
      };
      gsap.ticker.add(this.tickerCallback);
    }

    return {
      pause: () => {
        const entry = this.jobs.get(id);
        if (entry) {
          entry.paused = true;
        }
      },
      resume: () => {
        const entry = this.jobs.get(id);
        if (entry) {
          entry.paused = false;
          entry.lastRunMs = null;
        }
      },
      dispose: () => {
        this.jobs.delete(id);
        if (this.jobs.size === 0 && this.tickerCallback) {
          gsap.ticker.remove(this.tickerCallback);
          this.tickerCallback = null;
        }
      },
    };
  }

  get activeJobCount(): number {
    return this.jobs.size;
  }

  private tick(timeSeconds: number): void {
    if (typeof document !== "undefined" && document.hidden) {
      for (const entry of this.jobs.values()) {
        entry.lastRunMs = null;
      }
      return;
    }
    const timeMs = timeSeconds * 1000;
    const scrolling =
      typeof performance !== "undefined" &&
      performance.now() - this.lastScrollMs < SCROLL_HOLD_MS;
    const scale = this.fpsScale * (scrolling ? SCROLL_FPS_SCALE : 1);
    let budget = scrolling ? SCROLL_JOBS_PER_FRAME : Infinity;

    // While scrolling, serve the job that has waited longest first.
    const entries = scrolling
      ? [...this.jobs.values()].sort(
          (a, b) => (a.lastRunMs ?? -Infinity) - (b.lastRunMs ?? -Infinity),
        )
      : this.jobs.values();

    for (const entry of entries) {
      if (entry.paused) {
        continue;
      }
      if (budget <= 0) break;
      const fps = (entry.job.fps ?? DEFAULT_FPS) * scale;
      const minDelta = 1000 / fps;

      if (entry.lastRunMs !== null) {
        const delta = timeMs - entry.lastRunMs;
        if (delta < minDelta) {
          continue;
        }
      }

      const rawDtMs =
        entry.lastRunMs === null
          ? 1000 / DEFAULT_FPS
          : timeMs - entry.lastRunMs;
      const dtMs = Math.min(rawDtMs, MAX_DT_MS);
      try {
        entry.job.update(timeMs, dtMs);
      } catch (error) {
        if (!entry.errorLogged) {
          entry.errorLogged = true;
          console.error("ASCII scheduler job threw:", error);
        }
      }
      entry.lastRunMs = timeMs;
      budget -= 1;
    }
  }
}

export const scheduler = new Scheduler();
