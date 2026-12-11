import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSoundEngine } from "./engine";

/** Records every node the engine asks for; enough surface for the engine. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: AudioContextState = "suspended";
  currentTime = 0;
  sampleRate = 8000;
  destination = node();
  created = 0;
  resume = vi.fn(async () => {
    this.state = "running";
  });
  suspend = vi.fn(async () => {
    this.state = "suspended";
  });

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  private make(extra: Record<string, unknown> = {}) {
    this.created++;
    return node(extra);
  }
  createGain = () => this.make({ gain: param() });
  createBiquadFilter = () =>
    this.make({ frequency: param(), Q: param(), gain: param() });
  createDynamicsCompressor = () =>
    this.make({
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
    });
  createBufferSource = () => this.make({ start: vi.fn(), stop: vi.fn() });
  createOscillator = () =>
    this.make({ frequency: param(), start: vi.fn(), stop: vi.fn() });
  createStereoPanner = () => this.make({ pan: param() });
  createDelay = () => this.make({ delayTime: param() });
  createBuffer = (_channels: number, length: number, rate: number) => {
    const data = new Float32Array(length);
    return { duration: length / rate, getChannelData: () => data };
  };
}

function node(extra: Record<string, unknown> = {}) {
  return { connect: vi.fn(), disconnect: vi.fn(), ...extra };
}

function param() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  };
}

const lastCtx = () => FakeAudioContext.instances.at(-1)!;

beforeEach(() => {
  FakeAudioContext.instances = [];
  vi.stubGlobal("AudioContext", FakeAudioContext);
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("sound engine", () => {
  it("is on by default and persists the choice", () => {
    const engine = createSoundEngine();
    expect(engine.enabled).toBe(true);
    expect(engine.getSnapshot()).toBe(true);

    const cb = vi.fn();
    const off = engine.subscribe(cb);
    engine.setEnabled(false);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("sound")).toBe("off");
    expect(createSoundEngine().enabled).toBe(false);

    engine.setEnabled(true);
    expect(localStorage.getItem("sound")).toBe("on");
    off();
    engine.setEnabled(false);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it("creates nothing before unlock", () => {
    const engine = createSoundEngine();
    engine.bed("fire", 1);
    engine.sfx("splash");
    engine.setEnabled(false);
    engine.setEnabled(true);
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(engine.unlocked).toBe(false);
  });

  it("does not unlock while disabled", () => {
    const engine = createSoundEngine();
    engine.setEnabled(false);
    engine.unlock();
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it("unlocks once", () => {
    const engine = createSoundEngine();
    engine.unlock();
    engine.unlock();
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(engine.unlocked).toBe(true);
    expect(lastCtx().resume).toHaveBeenCalled();
  });

  it("plays beds and effects once unlocked, throttling repeats", () => {
    vi.useFakeTimers();
    const engine = createSoundEngine();
    engine.unlock();
    const ctx = lastCtx();
    const base = ctx.created;
    engine.bed("rain", 0.5);
    const afterBed = ctx.created;
    expect(afterBed).toBeGreaterThan(base);
    // Same level again schedules nothing new.
    engine.bed("rain", 0.5);
    expect(ctx.created).toBe(afterBed);

    engine.sfx("click");
    const afterSfx = ctx.created;
    expect(afterSfx).toBeGreaterThan(afterBed);
    engine.sfx("click");
    expect(ctx.created).toBe(afterSfx);
  });

  it("synthesizes the card sounds (riffle, deal, flip)", () => {
    vi.useFakeTimers();
    const engine = createSoundEngine();
    engine.unlock();
    const ctx = lastCtx();
    for (const kind of ["riffle", "deal", "flip"] as const) {
      const before = ctx.created;
      engine.sfx(kind);
      expect(ctx.created, kind).toBeGreaterThan(before);
    }
  });

  it("thocks for every fast keystroke, up to ~25 a second", () => {
    vi.useFakeTimers();
    const now = vi.spyOn(performance, "now");
    const engine = createSoundEngine();
    engine.unlock();
    const ctx = lastCtx();
    now.mockReturnValue(1000);
    let before = ctx.created;
    engine.sfx("thock");
    expect(ctx.created).toBeGreaterThan(before);
    // 50 ms later (20 keys a second) still sounds; a click would not.
    now.mockReturnValue(1050);
    before = ctx.created;
    engine.sfx("thock");
    expect(ctx.created).toBeGreaterThan(before);
    // 10 ms later is a double fire: dropped.
    now.mockReturnValue(1060);
    before = ctx.created;
    engine.sfx("thock");
    expect(ctx.created).toBe(before);
    before = ctx.created;
    engine.sfx("thock-space");
    expect(ctx.created).toBeGreaterThan(before);
    now.mockRestore();
  });

  it("layers a keystroke (click, body, case, release) and adds a stabiliser rattle to the big keys", () => {
    vi.useFakeTimers();
    const now = vi.spyOn(performance, "now");
    const engine = createSoundEngine();
    engine.unlock();
    const ctx = lastCtx();
    now.mockReturnValue(1000);
    let before = ctx.created;
    engine.sfx("thock");
    const key = ctx.created - before;
    now.mockReturnValue(2000);
    before = ctx.created;
    engine.sfx("thock-space");
    const space = ctx.created - before;
    // Five layers, each at least a source and a gain.
    expect(key).toBeGreaterThanOrEqual(10);
    expect(space).toBeGreaterThan(key);
    now.mockRestore();
  });

  it("is silent while disabled and resumes when enabled", () => {
    vi.useFakeTimers();
    const engine = createSoundEngine();
    engine.unlock();
    const ctx = lastCtx();
    engine.setEnabled(false);
    const before = ctx.created;
    engine.bed("sea", 1);
    engine.sfx("thunder");
    expect(ctx.created).toBe(before);
    vi.advanceTimersByTime(500);
    expect(ctx.suspend).toHaveBeenCalled();

    // The remembered bed level comes back with sound.
    engine.setEnabled(true);
    expect(ctx.created).toBeGreaterThan(before);
  });
});

describe("music", () => {
  it("creates nothing before unlock and keeps the level for later", async () => {
    vi.useFakeTimers();
    const engine = createSoundEngine();
    engine.music(0.8);
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(engine.beatPosition()).toBeNull();

    engine.unlock();
    const ctx = lastCtx();
    await Promise.resolve();
    expect(ctx.created).toBeGreaterThan(5);
    expect(engine.beatPosition()).not.toBeNull();
  });

  it("stays silent at level 0 and reads beats off the audio clock", async () => {
    vi.useFakeTimers();
    const engine = createSoundEngine();
    engine.unlock();
    const ctx = lastCtx();
    await Promise.resolve();
    const base = ctx.created;
    engine.music(0);
    expect(ctx.created).toBe(base);
    expect(engine.beatPosition()).toBeNull();

    engine.music(1);
    expect(ctx.created).toBeGreaterThan(base);
    // The first downbeat lands just after the graph is built.
    ctx.currentTime = 0.06 + 0.48 * 3;
    expect(engine.beatPosition()).toBeCloseTo(3, 6);
    // The scheduler places notes as the clock advances.
    const before = ctx.created;
    vi.advanceTimersByTime(50);
    expect(ctx.created).toBeGreaterThan(before);
  });

  it("does not touch the beds", async () => {
    vi.useFakeTimers();
    const engine = createSoundEngine();
    engine.unlock();
    const ctx = lastCtx();
    await Promise.resolve();
    engine.bed("sea", 0.5);
    const spy = vi.spyOn(engine, "bed");
    engine.music(1);
    engine.music(0.3);
    engine.music(0);
    expect(spy).not.toHaveBeenCalled();
    expect(ctx.created).toBeGreaterThan(0);
  });

  it("stops its graph a few seconds after the level reaches 0", async () => {
    vi.useFakeTimers();
    const engine = createSoundEngine();
    engine.unlock();
    const ctx = lastCtx();
    await Promise.resolve();
    engine.music(0.6);
    ctx.currentTime = 1;
    engine.music(0);
    ctx.currentTime = 3;
    vi.advanceTimersByTime(100);
    expect(engine.beatPosition()).not.toBeNull();
    ctx.currentTime = 6;
    vi.advanceTimersByTime(100);
    expect(engine.beatPosition()).toBeNull();
    // Nothing more is scheduled once stopped.
    const after = ctx.created;
    ctx.currentTime = 9;
    vi.advanceTimersByTime(1000);
    expect(ctx.created).toBe(after);
  });

  it("is off while sound is disabled", async () => {
    vi.useFakeTimers();
    const engine = createSoundEngine();
    engine.unlock();
    const ctx = lastCtx();
    await Promise.resolve();
    engine.setEnabled(false);
    const before = ctx.created;
    engine.music(1);
    expect(ctx.created).toBe(before);
    expect(engine.beatPosition()).toBeNull();
  });
});
