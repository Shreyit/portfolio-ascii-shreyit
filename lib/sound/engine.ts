import {
  BPM,
  LOOP_STEPS,
  arpAt,
  bassAt,
  bassLength,
  beatAt,
  chordAt,
  clapAt,
  hatAt,
  hz,
  kickAt,
  stepSeconds,
  stepTime,
  stepsToSchedule,
} from "./groove";

export type Bed =
  "fire" | "sea" | "wind" | "rain" | "water" | "underwater" | "snow";
export type Sfx =
  | "splash"
  | "stone"
  | "stoke"
  | "thunder"
  | "flap"
  | "bubble"
  | "scoop"
  | "chime"
  | "click"
  | "applause"
  | "shutter"
  | "riffle"
  | "deal"
  | "flip"
  | "pulse"
  | "thock"
  | "thock-space";

export interface SfxOptions {
  /** Stereo position, -1 (left) .. 1 (right). */
  pan?: number;
  /** Loudness 0..1, default 0.7. */
  intensity?: number;
}

export interface SoundEngine {
  readonly enabled: boolean;
  readonly unlocked: boolean;
  setEnabled(on: boolean): void;
  subscribe(cb: () => void): () => void;
  getSnapshot(): boolean;
  unlock(): void;
  bed(kind: Bed, level: number): void;
  sfx(kind: Sfx, opts?: SfxOptions): void;
  /**
   * The currents groove at `level` 0..1. Separate from the beds: callers keep
   * it at exactly 0 away from its interlude, and it stops after a few
   * seconds there.
   */
  music(level: number): void;
  /** Beats since the groove's first downbeat by the audio clock, or null. */
  beatPosition(): number | null;
}

type Noise = "white" | "pink" | "brown";

/** One-shot event generator inside a bed (Poisson process, `rate` per second). */
interface Emitter {
  rate: number;
  next: number;
  fire: (t: number) => void;
}

/** The groove's long-lived graph; notes are short-lived nodes fed into it. */
interface Music {
  out: GainNode;
  drums: GainNode;
  /** Ducked on every kick so the pad and bass breathe with it. */
  duck: GainNode;
  bassOsc: OscillatorNode;
  subOsc: OscillatorNode;
  bassFilter: BiquadFilterNode;
  bassAmp: GainNode;
  padOscs: OscillatorNode[];
  arpOsc: OscillatorNode;
  arpAmp: GainNode;
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
  /** Context time of step 0. */
  start: number;
  next: number;
  target: number;
  idleSince: number | null;
}

interface Voice {
  out: GainNode;
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
  events: Emitter[];
  target: number;
  /** Context time the bed reached a zero target; stopped 10 s later. */
  idleSince: number | null;
}

const STORAGE_KEY = "sound";
const MASTER = 0.35;
/** Bed output at level 1: everything sits well under the page. */
const BED_GAIN: Record<Bed, number> = {
  fire: 0.28,
  sea: 0.3,
  wind: 0.2,
  rain: 0.24,
  water: 0.22,
  underwater: 0.3,
  snow: 0.16,
};
/** Longest tail of each effect, so its bus can be disconnected afterwards. */
const SFX_TAIL_S: Record<Sfx, number> = {
  splash: 0.9,
  stone: 1,
  stoke: 1.2,
  thunder: 7,
  flap: 0.5,
  bubble: 0.3,
  scoop: 0.5,
  chime: 2.2,
  click: 0.1,
  applause: 2,
  shutter: 0.3,
  riffle: 1.1,
  deal: 0.25,
  flip: 0.35,
  pulse: 1.4,
  thock: 0.15,
  "thock-space": 0.2,
};
/** setTargetAtTime reaches ~95% after three time constants: a ~0.8 s fade. */
const FADE_TAU = 0.8 / 3;
const IDLE_STOP_S = 10;
const SFX_MIN_GAP_MS = 1000 / 12;
/** Fast typing runs past 12 keys a second; keystrokes get more room. */
const SFX_GAP_MS: Partial<Record<Sfx, number>> = {
  thock: 1000 / 25,
  "thock-space": 1000 / 25,
};
const TICK_MS = 100;
const LOOKAHEAD_S = 0.25;
const NOISE_S = 3;
/** Crossfaded into the loop seam so looping noise never clicks. */
const SEAM_S = 0.05;
/** Exponential ramps cannot reach zero. */
const SILENT = 0.0001;
/** Groove output at level 1. */
const MUSIC_GAIN = 0.62;
/** ~0.15 s to settle on a new scroll level. */
const MUSIC_TAU = 0.15 / 3;
/** Seconds at level 0 before the groove's graph is torn down. */
const MUSIC_IDLE_S = 4;
const MUSIC_TICK_MS = 25;
const MUSIC_LOOKAHEAD_S = 0.12;
const CHIME_HZ = [1046.5, 1174.66, 1318.51, 1567.98, 1760];

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const pick = <T>(list: readonly T[]): T =>
  list[Math.floor(Math.random() * list.length)]!;
/** Exponential inter-arrival time: events feel random, not metronomic. */
const gap = (rate: number) => -Math.log(1 - Math.random()) / rate;
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

function audioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext
  );
}

function readEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

function envelope(
  p: AudioParam,
  t: number,
  peak: number,
  attack: number,
  decay: number,
): void {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(Math.max(peak, SILENT * 2), t + attack);
  p.exponentialRampToValueAtTime(SILENT, t + attack + decay);
}

interface BurstOptions {
  color?: Noise;
  dur: number;
  type: BiquadFilterType;
  freq: number;
  /** Filter sweep target, reached at the end of `dur`. */
  to?: number;
  q?: number;
  peak: number;
  attack?: number;
  pan?: number;
}

interface ToneOptions {
  freq: number;
  to?: number;
  /** Seconds for the pitch glide; defaults to the whole note. */
  glide?: number;
  dur: number;
  peak: number;
  attack?: number;
  type?: OscillatorType;
  pan?: number;
}

/**
 * Web Audio synthesis for the scenes: looping noise beds shaped by filters and
 * slow LFOs, plus short one-shot effects. Nothing touches the audio stack
 * until unlock() runs inside a user gesture, and every call is a no-op while
 * sound is off, so callers never need to guard.
 */
class WebSoundEngine implements SoundEngine {
  private on = readEnabled();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<Noise, AudioBuffer>();
  private voices = new Map<Bed, Voice>();
  /** Desired bed levels, kept while muted so enabling picks them back up. */
  private targets = new Map<Bed, number>();
  private lastSfx = new Map<Sfx, number>();
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private groove: Music | null = null;
  private musicTarget = 0;
  private musicTimer: ReturnType<typeof setInterval> | null = null;

  get enabled(): boolean {
    return this.on;
  }

  get unlocked(): boolean {
    return this.ctx !== null;
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  getSnapshot = (): boolean => this.on;

  setEnabled(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    try {
      localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
    } catch {
      // Not persisted; the default applies next visit.
    }
    this.emit();
    const ctx = this.ctx;
    if (!on) {
      this.stopTimer();
      this.stopMusicTimer();
      if (ctx && this.master) {
        this.master.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
        // Suspend after the fade so muting never clicks.
        this.clearSuspend();
        this.suspendTimer = setTimeout(() => {
          this.suspendTimer = null;
          if (!this.on) void ctx.suspend().catch(() => {});
        }, 300);
      }
      return;
    }
    if (ctx) {
      this.clearSuspend();
      void ctx.resume().catch(() => {});
      this.master?.gain.setTargetAtTime(MASTER, ctx.currentTime, 0.1);
      this.applyTargets();
      this.syncTimer();
    } else if (
      typeof navigator !== "undefined" &&
      navigator.userActivation?.hasBeenActive
    ) {
      // A gesture already happened (the toggle click itself), so the context
      // is allowed to start now.
      this.unlock();
    }
  }

  unlock(): void {
    if (!this.on) return;
    if (this.ctx) {
      if (this.ctx.state !== "running") void this.ctx.resume().catch(() => {});
      return;
    }
    const Ctor = audioContextCtor();
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      return;
    }
    const master = ctx.createGain();
    master.gain.value = 0;
    master.gain.setTargetAtTime(MASTER, ctx.currentTime, 0.1);
    // Gentle bus compression keeps stacked effects (applause over rain) from
    // jumping out.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.25;
    master.connect(comp);
    comp.connect(ctx.destination);
    this.ctx = ctx;
    this.master = master;
    void ctx.resume().catch(() => {});
    // Background tabs fall silent; beds continue when the page returns.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) void ctx.suspend().catch(() => {});
      else if (this.on) void ctx.resume().catch(() => {});
    });
    this.emit();
    this.applyTargets();
  }

  bed(kind: Bed, level: number): void {
    const target = clamp(Number.isFinite(level) ? level : 0, 0, 1);
    this.targets.set(kind, target);
    if (this.on && this.ctx) this.applyBed(kind, target);
  }

  sfx(kind: Sfx, opts: SfxOptions = {}): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!this.on || !ctx || !master) return;
    const now = performance.now();
    const gap = SFX_GAP_MS[kind] ?? SFX_MIN_GAP_MS;
    if (now - (this.lastSfx.get(kind) ?? -Infinity) < gap) return;
    this.lastSfx.set(kind, now);

    const intensity = clamp(opts.intensity ?? 0.7, 0, 1);
    const bus = ctx.createGain();
    bus.gain.value = 0.35 + intensity * 0.65;
    const pan = this.panner(opts.pan);
    if (pan) {
      bus.connect(pan);
      pan.connect(master);
    } else bus.connect(master);
    setTimeout(
      () => {
        bus.disconnect();
        pan?.disconnect();
      },
      (SFX_TAIL_S[kind] + 0.5) * 1000,
    );
    this.play(kind, bus, ctx.currentTime + 0.005, intensity);
  }

  music(level: number): void {
    const target = clamp(Number.isFinite(level) ? level : 0, 0, 1);
    this.musicTarget = target;
    if (this.on && this.ctx) this.applyMusic(target);
  }

  beatPosition(): number | null {
    const ctx = this.ctx;
    const g = this.groove;
    if (!this.on || !ctx || !g || ctx.state !== "running") return null;
    // What is heard now left the graph this long ago.
    const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    return Math.max(0, beatAt(g.start, ctx.currentTime - latency, BPM));
  }

  private applyMusic(target: number): void {
    const ctx = this.ctx!;
    let g = this.groove;
    if (!g) {
      if (target <= 0) return;
      g = this.buildMusic();
      this.groove = g;
    } else if (
      target === g.target ||
      (target > 0 && Math.abs(g.target - target) < 0.005)
    ) {
      // Scroll reports often; only real changes schedule automation, but an
      // exact 0 always lands.
      if (this.musicTimer === null) this.startMusicTimer();
      return;
    }
    g.target = target;
    g.idleSince = target > 0 ? null : ctx.currentTime;
    g.out.gain.setTargetAtTime(target * MUSIC_GAIN, ctx.currentTime, MUSIC_TAU);
    if (this.musicTimer === null) this.startMusicTimer();
  }

  private startMusicTimer(): void {
    this.musicTimer = setInterval(() => this.musicTick(), MUSIC_TICK_MS);
    this.musicTick();
  }

  private stopMusicTimer(): void {
    if (this.musicTimer !== null) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  private musicTick(): void {
    const ctx = this.ctx;
    const g = this.groove;
    if (!ctx || !g) return this.stopMusicTimer();
    const now = ctx.currentTime;
    if (
      g.target <= 0 &&
      g.idleSince !== null &&
      now - g.idleSince > MUSIC_IDLE_S
    ) {
      for (const s of g.sources) s.stop();
      for (const n of g.nodes) n.disconnect();
      this.groove = null;
      this.stopMusicTimer();
      return;
    }
    const { first, end } = stepsToSchedule(
      g.start,
      g.next,
      now,
      now + MUSIC_LOOKAHEAD_S,
    );
    for (let step = first; step < end; step++) {
      this.playStep(g, step, Math.max(now, stepTime(g.start, step)));
    }
    g.next = end;
  }

  /** Persistent oscillators for pad, bass and arp; drums are one-shots. */
  private buildMusic(): Music {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime;
    const nodes: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];
    const keep = <T extends AudioNode>(n: T): T => {
      nodes.push(n);
      return n;
    };
    const osc = (type: OscillatorType, freq: number) => {
      const o = keep(ctx.createOscillator());
      o.type = type;
      o.frequency.value = freq;
      o.start(t0);
      sources.push(o);
      return o;
    };
    const chain = (...list: AudioNode[]) => {
      for (let i = 0; i < list.length - 1; i++) list[i]!.connect(list[i + 1]!);
    };
    const lfo = (freq: number, depth: number, param: AudioParam) => {
      const d = keep(this.gain(depth));
      osc("sine", freq).connect(d);
      d.connect(param);
    };

    const out = keep(this.gain(0));
    out.connect(this.master!);
    const drums = keep(this.gain(0.9));
    drums.connect(out);
    const duck = keep(this.gain(1));
    duck.connect(out);

    // Pad: four voices of two detuned saws through a slow resonant lowpass
    // sweep, then a four-stage phaser (swept allpasses mixed with the dry).
    const chord = chordAt(0);
    const padFilter = keep(this.filter("lowpass", 1100, 3.5));
    const padOscs: OscillatorNode[] = [];
    chord.pad.forEach((note) => {
      for (const detune of [0.996, 1.004]) {
        const o = osc("sawtooth", hz(note) * detune);
        o.connect(padFilter);
        padOscs.push(o);
      }
    });
    lfo(1 / 19, 750, padFilter.frequency);
    const sweep = keep(this.gain(650));
    osc("sine", 0.17).connect(sweep);
    let stage: AudioNode = padFilter;
    for (let k = 0; k < 4; k++) {
      const ap = keep(this.filter("allpass", 900, 0.8));
      sweep.connect(ap.frequency);
      stage.connect(ap);
      stage = ap;
    }
    const padAmp = keep(this.gain(0.05));
    const dry = keep(this.gain(0.5));
    const wet = keep(this.gain(0.5));
    chain(padFilter, dry, padAmp);
    chain(stage, wet, padAmp);
    padAmp.connect(duck);

    // Bass: a saw over a sine sub, through a plucked lowpass.
    const bassFilter = keep(this.filter("lowpass", 300, 4));
    const bassAmp = keep(this.gain(0));
    const bassOsc = osc("sawtooth", hz(chord.root));
    const subOsc = osc("sine", hz(chord.root));
    const subLevel = keep(this.gain(0.9));
    bassOsc.connect(bassFilter);
    chain(subOsc, subLevel, bassFilter, bassAmp, duck);

    // Arpeggio: a soft square into a dotted-eighth echo.
    const arpOsc = osc("square", 440);
    const arpTone = keep(this.filter("lowpass", 2200, 1));
    const arpAmp = keep(this.gain(0));
    const echo = keep(ctx.createDelay(1));
    echo.delayTime.value = stepSeconds() * 3;
    const fb = keep(this.gain(0.38));
    const echoTone = keep(this.filter("lowpass", 1800));
    chain(arpOsc, arpTone, arpAmp, out);
    chain(arpAmp, echo, echoTone, fb, echo);
    echoTone.connect(out);

    return {
      out,
      drums,
      duck,
      bassOsc,
      subOsc,
      bassFilter,
      bassAmp,
      padOscs,
      arpOsc,
      arpAmp,
      nodes,
      sources,
      start: t0 + 0.06,
      next: 0,
      target: 0,
      idleSince: null,
    };
  }

  /** Places one sixteenth of the groove at context time `t`. */
  private playStep(g: Music, step: number, t: number): void {
    const s = step % LOOP_STEPS;
    if (s % 16 === 0) {
      // New bar: the pad voices glide to its chord.
      const pad = chordAt(s).pad;
      for (let k = 0; k < g.padOscs.length; k++)
        g.padOscs[k]!.frequency.setTargetAtTime(
          hz(pad[k >> 1]!) * (k & 1 ? 1.004 : 0.996),
          t,
          0.03,
        );
    }
    if (kickAt(s)) {
      this.tone(g.drums, t, {
        freq: 150,
        to: 46,
        glide: 0.11,
        dur: 0.32,
        peak: 0.95,
        attack: 0.002,
      });
      this.burst(g.drums, t, {
        dur: 0.006,
        type: "highpass",
        freq: 3000,
        peak: 0.12,
        attack: 0.0005,
      });
      g.duck.gain.setValueAtTime(0.4, t);
      g.duck.gain.setTargetAtTime(1, t + 0.02, 0.1);
    }
    const hat = hatAt(s);
    if (hat)
      this.burst(g.drums, t, {
        dur: hat.open ? 0.22 : 0.035,
        type: "highpass",
        freq: 7800,
        q: 0.7,
        peak: hat.level * 0.32,
        attack: 0.001,
        pan: s % 2 ? 0.25 : -0.15,
      });
    if (clapAt(s)) {
      for (const d of [0, 0.011, 0.023])
        this.burst(g.drums, t + d, {
          color: "pink",
          dur: d > 0.02 ? 0.13 : 0.012,
          type: "bandpass",
          freq: 1500,
          q: 1.4,
          peak: 0.32,
          attack: 0.001,
        });
    }
    const bass = bassAt(s);
    if (bass >= 0) {
      const end = t + bassLength(s) * stepSeconds() * 0.88;
      const f = hz(bass);
      g.bassOsc.frequency.setValueAtTime(f, t);
      g.subOsc.frequency.setValueAtTime(f, t);
      g.bassAmp.gain.setValueAtTime(0, t);
      g.bassAmp.gain.linearRampToValueAtTime(0.42, t + 0.008);
      g.bassAmp.gain.setTargetAtTime(0.3, t + 0.01, 0.08);
      g.bassAmp.gain.setTargetAtTime(0, end, 0.02);
      g.bassFilter.frequency.setValueAtTime(950, t);
      g.bassFilter.frequency.setTargetAtTime(260, t, 0.07);
    }
    const arp = arpAt(s);
    if (arp >= 0) {
      g.arpOsc.frequency.setValueAtTime(hz(arp), t);
      g.arpAmp.gain.setValueAtTime(0, t);
      g.arpAmp.gain.linearRampToValueAtTime(0.05, t + 0.004);
      g.arpAmp.gain.setTargetAtTime(0, t + 0.02, 0.035);
    }
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  private clearSuspend(): void {
    if (this.suspendTimer !== null) clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
  }

  private applyTargets(): void {
    for (const [kind, level] of this.targets) this.applyBed(kind, level);
    this.applyMusic(this.musicTarget);
  }

  private applyBed(kind: Bed, target: number): void {
    const ctx = this.ctx!;
    let voice = this.voices.get(kind);
    if (!voice) {
      if (target <= 0) return;
      voice = this.build(kind);
      this.voices.set(kind, voice);
    } else if (Math.abs(voice.target - target) < 0.005) {
      // Callers may report every frame; only real changes schedule automation.
      return;
    }
    voice.target = target;
    voice.idleSince = target > 0 ? null : ctx.currentTime;
    voice.out.gain.setTargetAtTime(
      target * BED_GAIN[kind],
      ctx.currentTime,
      FADE_TAU,
    );
    this.syncTimer();
  }

  /** The scheduler runs only while a bed has events to place or is idling. */
  private syncTimer(): void {
    let needed = false;
    for (const v of this.voices.values()) {
      if (v.target <= 0 || v.events.length > 0) needed = true;
    }
    if (needed && this.on && this.timer === null) {
      this.timer = setInterval(() => this.tick(), TICK_MS);
    } else if (!needed) this.stopTimer();
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD_S;
    for (const [kind, v] of this.voices) {
      if (v.target <= 0) {
        if (v.idleSince !== null && now - v.idleSince > IDLE_STOP_S) {
          for (const s of v.sources) s.stop();
          for (const n of v.nodes) n.disconnect();
          this.voices.delete(kind);
        }
        continue;
      }
      for (const e of v.events) {
        // A throttled timer must not dump a backlog of events at once.
        if (e.next < now) e.next = now + gap(e.rate);
        while (e.next < horizon) {
          e.fire(e.next);
          e.next += gap(e.rate);
        }
      }
    }
    this.syncTimer();
  }

  /** Cached noise, generated once per context; sfx never allocate buffers. */
  private noise(color: Noise): AudioBuffer {
    const cached = this.buffers.get(color);
    if (cached) return cached;
    const ctx = this.ctx!;
    const rate = ctx.sampleRate;
    const len = Math.floor(NOISE_S * rate);
    const seam = Math.floor(SEAM_S * rate);
    const raw = new Float32Array(len + seam);
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0,
      last = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      if (color === "white") raw[i] = w;
      else if (color === "brown") {
        last = (last + 0.02 * w) / 1.02;
        raw[i] = last;
      } else {
        // Paul Kellet's pink filter.
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        raw[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
      }
    }
    const buffer = ctx.createBuffer(1, len, rate);
    const data = buffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < len; i++) {
      // Blend the overflow into the head so sample len-1 flows into sample 0.
      const v =
        i < seam
          ? raw[i]! * (i / seam) + raw[len + i]! * (1 - i / seam)
          : raw[i]!;
      data[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
    const scale = peak > 0 ? 0.9 / peak : 1;
    for (let i = 0; i < len; i++) data[i] = data[i]! * scale;
    this.buffers.set(color, buffer);
    return buffer;
  }

  private panner(pan: number | undefined): StereoPannerNode | null {
    const ctx = this.ctx!;
    if (
      pan === undefined ||
      !pan ||
      typeof ctx.createStereoPanner !== "function"
    )
      return null;
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    return p;
  }

  /** Short filtered noise; the nodes disconnect themselves when it ends. */
  private burst(dest: AudioNode, t: number, o: BurstOptions): void {
    const ctx = this.ctx!;
    const buf = this.noise(o.color ?? "white");
    const attack = o.attack ?? 0.002;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = attack + o.dur > buf.duration - 0.2;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.freq, t);
    if (o.to)
      f.frequency.exponentialRampToValueAtTime(o.to, t + attack + o.dur);
    const g = ctx.createGain();
    envelope(g.gain, t, o.peak, attack, o.dur);
    const p = this.panner(o.pan);
    src.connect(f);
    f.connect(g);
    if (p) {
      g.connect(p);
      p.connect(dest);
    } else g.connect(dest);
    src.start(t, src.loop ? 0 : rand(0, buf.duration - attack - o.dur - 0.1));
    src.stop(t + attack + o.dur + 0.05);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
      p?.disconnect();
    };
  }

  private tone(dest: AudioNode, t: number, o: ToneOptions): void {
    const ctx = this.ctx!;
    const attack = o.attack ?? 0.004;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? "sine";
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.to)
      osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide ?? o.dur));
    const g = ctx.createGain();
    envelope(g.gain, t, o.peak, attack, o.dur);
    const p = this.panner(o.pan);
    osc.connect(g);
    if (p) {
      g.connect(p);
      p.connect(dest);
    } else g.connect(dest);
    osc.start(t);
    osc.stop(t + attack + o.dur + 0.05);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
      p?.disconnect();
    };
  }

  private chime(
    dest: AudioNode,
    t: number,
    freq: number,
    peak: number,
    decay: number,
    pan?: number,
  ): void {
    // Two slightly detuned partials beat slowly like a struck bell; a faint
    // inharmonic overtone gives it the metal.
    this.tone(dest, t, { freq, dur: decay, peak, attack: 0.003, pan });
    this.tone(dest, t, {
      freq: freq * 1.004,
      dur: decay * 0.9,
      peak: peak * 0.7,
      attack: 0.003,
      pan,
    });
    this.tone(dest, t, {
      freq: freq * 2.76,
      dur: decay * 0.3,
      peak: peak * 0.18,
      attack: 0.002,
      pan,
    });
  }

  private crackle(dest: AudioNode, t: number, scale = 1): void {
    const r = Math.random();
    this.burst(dest, t, {
      dur: rand(0.004, 0.022),
      type: "bandpass",
      freq: rand(1500, 6500),
      q: rand(1, 4),
      peak: (0.12 + r * r * 0.7) * scale,
      attack: 0.0008,
      pan: rand(-0.3, 0.3),
    });
  }

  private droplet(
    dest: AudioNode,
    t: number,
    peak: number,
    pan?: number,
  ): void {
    const freq = rand(900, 1900);
    this.tone(dest, t, {
      freq,
      to: freq * 0.45,
      glide: 0.05,
      dur: rand(0.05, 0.09),
      peak,
      attack: 0.002,
      pan,
    });
  }

  private bubble(
    dest: AudioNode,
    t: number,
    peak: number,
    lo = 400,
    hi = 1200,
    pan?: number,
  ): void {
    this.tone(dest, t, {
      freq: lo,
      to: hi,
      glide: 0.07,
      dur: 0.09,
      peak,
      attack: 0.004,
      pan,
    });
  }

  /** Looping noise through a chain of nodes into `dest`, started at a random offset. */
  private loop(
    v: Voice,
    color: Noise,
    chain: AudioNode[],
    dest: AudioNode,
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(color);
    src.loop = true;
    let prev: AudioNode = src;
    for (const n of chain) {
      prev.connect(n);
      prev = n;
    }
    prev.connect(dest);
    src.start(ctx.currentTime, rand(0, NOISE_S));
    v.sources.push(src);
    v.nodes.push(src, ...chain);
  }

  /** Slow sine modulating `param` by +/- depth. */
  private lfo(v: Voice, hz: number, depth: number, param: AudioParam): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.value = depth;
    osc.connect(g);
    g.connect(param);
    osc.start(ctx.currentTime);
    v.sources.push(osc);
    v.nodes.push(osc, g);
  }

  private filter(
    type: BiquadFilterType,
    freq: number,
    q = 0.7,
  ): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  private gain(value: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = value;
    return g;
  }

  private build(kind: Bed): Voice {
    const out = this.gain(0);
    out.connect(this.master!);
    const v: Voice = {
      out,
      nodes: [out],
      sources: [],
      events: [],
      target: 0,
      idleSince: null,
    };
    const every = (rate: number, fire: (t: number) => void) =>
      v.events.push({ rate, next: 0, fire });

    switch (kind) {
      case "fire": {
        const body = this.gain(0.55);
        this.loop(v, "brown", [this.filter("lowpass", 320), body], out);
        // Flicker: the rumble breathes a little.
        this.lfo(v, 0.3, 0.12, body.gain);
        const hiss = this.gain(0.04);
        this.loop(v, "pink", [this.filter("bandpass", 2200, 0.6), hiss], out);
        every(9, (t) => this.crackle(out, t));
        // Occasional deeper pop of a splitting log.
        every(0.5, (t) =>
          this.burst(out, t, {
            dur: 0.05,
            type: "bandpass",
            freq: rand(450, 1100),
            q: 2,
            peak: 0.45,
            attack: 0.001,
          }),
        );
        break;
      }
      case "sea": {
        const lp = this.filter("lowpass", 520);
        const swell = this.gain(0.55);
        this.loop(v, "brown", [lp, swell], out);
        this.lfo(v, 0.12, 300, lp.frequency);
        this.lfo(v, 0.12, 0.3, swell.gain);
        // Foam wash on top, riding the same wave period.
        const wash = this.gain(0.06);
        this.loop(v, "pink", [this.filter("bandpass", 1100, 0.5), wash], out);
        this.lfo(v, 0.12, 0.05, wash.gain);
        break;
      }
      case "wind": {
        const bp = this.filter("bandpass", 520, 1.3);
        const body = this.gain(0.8);
        this.loop(v, "pink", [bp, body], out);
        // Two incommensurate LFOs make the centre wander without repeating.
        this.lfo(v, 0.053, 260, bp.frequency);
        this.lfo(v, 0.131, 110, bp.frequency);
        this.lfo(v, 0.071, 0.3, body.gain);
        break;
      }
      case "rain": {
        const shelf = this.filter("highshelf", 4000);
        shelf.gain.value = 4;
        this.loop(
          v,
          "pink",
          [this.filter("bandpass", 2600, 0.4), shelf, this.gain(0.7)],
          out,
        );
        this.loop(
          v,
          "brown",
          [this.filter("lowpass", 400), this.gain(0.15)],
          out,
        );
        every(14, (t) =>
          this.burst(out, t, {
            dur: rand(0.003, 0.009),
            type: "bandpass",
            freq: rand(3000, 8000),
            q: rand(1, 3),
            peak: rand(0.05, 0.25),
            attack: 0.0006,
            pan: rand(-0.7, 0.7),
          }),
        );
        break;
      }
      case "water": {
        const body = this.gain(0.7);
        this.loop(
          v,
          "pink",
          [this.filter("highpass", 700), this.filter("lowpass", 6000), body],
          out,
        );
        this.lfo(v, 0.2, 0.08, body.gain);
        every(1.2, (t) =>
          this.droplet(out, t, rand(0.12, 0.28), rand(-0.5, 0.5)),
        );
        break;
      }
      case "underwater": {
        const lp = this.filter("lowpass", 180);
        this.loop(v, "brown", [lp, this.gain(0.9)], out);
        this.lfo(v, 0.08, 60, lp.frequency);
        // Bubbles arrive muffled, as if from across the reef.
        const muffle = this.filter("lowpass", 1500);
        muffle.connect(out);
        v.nodes.push(muffle);
        every(1.5, (t) => {
          const n = Math.random() < 0.3 ? 3 : 1;
          for (let i = 0; i < n; i++)
            this.bubble(
              muffle,
              t + i * rand(0.05, 0.12),
              rand(0.08, 0.18),
              rand(250, 450),
              rand(700, 1100),
            );
        });
        break;
      }
      case "snow": {
        const bp = this.filter("bandpass", 700, 0.8);
        this.loop(v, "pink", [bp, this.gain(0.5)], out);
        this.lfo(v, 0.04, 200, bp.frequency);
        // Chimes sound distant: a soft dark echo behind them.
        const send = this.gain(1);
        const delay = this.ctx!.createDelay(1);
        delay.delayTime.value = 0.33;
        const fb = this.gain(0.35);
        const dark = this.filter("lowpass", 2500);
        send.connect(out);
        send.connect(delay);
        delay.connect(dark);
        dark.connect(fb);
        fb.connect(delay);
        dark.connect(out);
        v.nodes.push(send, delay, fb, dark);
        every(0.12, (t) =>
          this.chime(send, t, pick(CHIME_HZ), 0.05, 2.5, rand(-0.6, 0.6)),
        );
        break;
      }
    }
    return v;
  }

  private play(kind: Sfx, bus: AudioNode, t: number, i: number): void {
    switch (kind) {
      case "splash":
        this.burst(bus, t, {
          dur: 0.45,
          type: "bandpass",
          freq: 2600,
          to: 380,
          q: 1,
          peak: 0.5,
          attack: 0.005,
        });
        for (let k = 0; k < 3; k++)
          this.droplet(bus, t + rand(0.08, 0.35), rand(0.05, 0.12));
        break;
      case "stone":
        this.tone(bus, t, {
          freq: 170,
          to: 60,
          dur: 0.14,
          peak: 0.6,
          attack: 0.002,
        });
        this.burst(bus, t + 0.02, {
          dur: 0.35,
          type: "bandpass",
          freq: 2000,
          to: 400,
          q: 1,
          peak: 0.3,
          attack: 0.004,
        });
        break;
      case "stoke":
        this.burst(bus, t, {
          color: "pink",
          dur: 0.45,
          type: "bandpass",
          freq: 300,
          to: 1300,
          q: 0.8,
          peak: 0.45,
          attack: 0.15,
        });
        for (let k = 0; k < 10; k++)
          this.crackle(bus, t + rand(0.1, 0.65), 0.8);
        break;
      case "thunder": {
        // Distance: the rumble trails the flash.
        const s = t + rand(0.15, 0.5);
        this.burst(bus, s, {
          dur: 0.09,
          type: "highpass",
          freq: 1400,
          q: 0.5,
          peak: 0.4 * (0.5 + i),
          attack: 0.002,
        });
        this.rumble(bus, s + 0.04);
        break;
      }
      case "flap":
        for (const d of [0, 0.14])
          this.burst(bus, t + d, {
            color: "pink",
            dur: 0.09,
            type: "lowpass",
            freq: 650,
            to: 240,
            q: 0.5,
            peak: 0.35,
            attack: 0.015,
          });
        break;
      case "bubble":
        this.bubble(bus, t, 0.25);
        break;
      case "scoop":
        // Crunch is a quick run of grains rather than one smooth burst.
        for (let k = 0; k < 7; k++)
          this.burst(bus, t + k * 0.022 + rand(0, 0.01), {
            dur: rand(0.01, 0.025),
            type: "bandpass",
            freq: rand(1200, 2600),
            q: 0.8,
            peak: rand(0.12, 0.25),
            attack: 0.002,
          });
        this.burst(bus, t, {
          color: "pink",
          dur: 0.16,
          type: "lowpass",
          freq: 900,
          q: 0.5,
          peak: 0.12,
          attack: 0.01,
        });
        break;
      case "chime":
        this.chime(bus, t, pick(CHIME_HZ), 0.15, 1.6);
        break;
      case "click":
        this.burst(bus, t, {
          dur: 0.008,
          type: "highpass",
          freq: 2500,
          q: 0.7,
          peak: 0.3,
          attack: 0.0005,
        });
        break;
      case "applause": {
        const n = Math.round(25 + 45 * i);
        for (let k = 0; k < n; k++) {
          // Triangular spread: the clapping swells, then thins out.
          const pos = (Math.random() + Math.random()) / 2;
          this.burst(bus, t + pos * 1.5, {
            dur: rand(0.01, 0.025),
            type: "bandpass",
            freq: rand(1000, 2600),
            q: 1.5,
            peak: rand(0.06, 0.16) * (1 - Math.abs(pos - 0.5)),
            attack: 0.001,
            pan: rand(-0.6, 0.6),
          });
        }
        break;
      }
      case "shutter":
        this.tone(bus, t, {
          freq: 180,
          to: 90,
          dur: 0.04,
          peak: 0.15,
          attack: 0.001,
        });
        this.burst(bus, t, {
          dur: 0.012,
          type: "bandpass",
          freq: 4000,
          q: 3,
          peak: 0.5,
          attack: 0.0005,
        });
        this.burst(bus, t + 0.085, {
          dur: 0.018,
          type: "bandpass",
          freq: 2600,
          q: 3,
          peak: 0.45,
          attack: 0.0005,
        });
        break;
      case "riffle": {
        // Two halves of a deck interleaving: a fast, slowing run of paper
        // ticks, alternating sides, with a soft whoosh as they settle.
        const n = 26;
        for (let k = 0; k < n; k++) {
          const p = k / n;
          this.burst(bus, t + 0.08 + p * p * 0.55 + rand(0, 0.006), {
            dur: rand(0.006, 0.014),
            type: "bandpass",
            freq: rand(2800, 5200),
            q: 1.6,
            peak: rand(0.08, 0.16) * (1 - p * 0.5),
            attack: 0.0006,
            pan: k % 2 ? 0.35 : -0.35,
          });
        }
        this.burst(bus, t + 0.7, {
          color: "pink",
          dur: 0.16,
          type: "lowpass",
          freq: 1400,
          to: 500,
          q: 0.6,
          peak: 0.12,
          attack: 0.01,
        });
        break;
      }
      case "deal":
        // A card sliding across felt.
        this.burst(bus, t, {
          color: "pink",
          dur: 0.12,
          type: "bandpass",
          freq: 2200,
          to: 900,
          q: 0.9,
          peak: 0.14,
          attack: 0.02,
        });
        break;
      case "flip":
        // Air off the card face, then the tap as it lands.
        this.burst(bus, t, {
          dur: 0.14,
          type: "bandpass",
          freq: 900,
          to: 3200,
          q: 0.8,
          peak: 0.12,
          attack: 0.03,
        });
        this.burst(bus, t + 0.17, {
          dur: 0.012,
          type: "bandpass",
          freq: 3400,
          q: 2,
          peak: 0.22,
          attack: 0.0006,
        });
        break;
      case "pulse":
        // A deep thump under a falling filtered sweep.
        this.tone(bus, t, {
          freq: 120,
          to: 38,
          glide: 0.25,
          dur: 0.5,
          peak: 0.7,
          attack: 0.003,
        });
        this.burst(bus, t, {
          color: "pink",
          dur: 0.9,
          type: "bandpass",
          freq: 2400,
          to: 180,
          q: 3,
          peak: 0.18,
          attack: 0.01,
        });
        break;
      case "thock":
        this.thock(bus, t, false);
        break;
      case "thock-space":
        this.thock(bus, t, true);
        break;
    }
  }

  /**
   * A lubed linear switch on a gasket-mount board with PBT caps: a soft,
   * bright top click (band-passed noise around 4-6 kHz), a rounded
   * "creamy" body with a quick pitch drop, a faint low thud from the case,
   * then the bottom-out/release clack a beat later at a lower level. Pitch,
   * level and click brightness vary a little per press so a run of keys
   * never sounds like one sample. `heavy` (space, enter, backspace) is
   * deeper and longer, with a soft stabiliser rattle as the far end lands.
   */
  private thock(dest: AudioNode, t: number, heavy: boolean): void {
    const p = rand(0.94, 1.06) * (heavy ? 0.74 : 1);
    const g = rand(0.88, 1.12);
    const bright = rand(0.85, 1.15);
    // The top click: short and soft, more "tok" than "tick".
    this.burst(dest, t, {
      dur: heavy ? 0.013 : 0.009,
      type: "bandpass",
      freq: (heavy ? 3900 : 5000) * bright,
      q: 1.3,
      peak: 0.15 * g,
      attack: 0.0005,
    });
    // The creamy body: a rounded mid that drops in pitch as the cap lands.
    this.tone(dest, t + 0.001, {
      freq: 360 * p,
      to: 250 * p,
      glide: 0.028,
      dur: heavy ? 0.05 : 0.035,
      peak: 0.3 * g,
      attack: 0.0012,
      type: "triangle",
    });
    // The case answering: a low, short thud.
    this.tone(dest, t + 0.002, {
      freq: 118 * p,
      to: 92 * p,
      glide: 0.04,
      dur: heavy ? 0.07 : 0.05,
      peak: (heavy ? 0.26 : 0.18) * g,
      attack: 0.002,
    });
    // Bottom-out and release: a second, smaller clack a beat later.
    const back = t + rand(0.025, 0.035);
    this.burst(dest, back, {
      dur: 0.006,
      type: "bandpass",
      freq: 3300 * bright,
      q: 1.1,
      peak: 0.055 * g,
      attack: 0.0005,
    });
    this.tone(dest, back, {
      freq: 300 * p,
      to: 240 * p,
      dur: 0.014,
      peak: 0.08 * g,
      attack: 0.001,
      type: "triangle",
    });
    if (!heavy) return;
    // Stabiliser wire: two faint, uneven ticks as each end settles.
    for (const at of [rand(0.007, 0.011), rand(0.015, 0.021)])
      this.burst(dest, t + at, {
        dur: 0.008,
        type: "bandpass",
        freq: 2400 * bright,
        q: 2.2,
        peak: 0.045 * g,
        attack: 0.0005,
      });
  }

  /** Thunder body: rolling brown noise with a few uneven swells. */
  private rumble(dest: AudioNode, t: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise("brown");
    src.loop = true;
    const lp = this.filter("lowpass", 420);
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.exponentialRampToValueAtTime(110, t + 4.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.9, t + 0.3);
    let at = t + 0.3;
    let level = 0.9;
    for (let k = 0; k < 4; k++) {
      at += rand(0.35, 0.7);
      level *= rand(0.6, 0.95);
      g.gain.linearRampToValueAtTime(level * rand(0.6, 1.2), at);
    }
    g.gain.exponentialRampToValueAtTime(SILENT, t + 6);
    src.connect(lp);
    lp.connect(g);
    g.connect(dest);
    src.start(t, rand(0, NOISE_S));
    src.stop(t + 6.1);
    src.onended = () => {
      src.disconnect();
      lp.disconnect();
      g.disconnect();
    };
  }
}

/** A fresh engine; the app uses the `sound` singleton (tests build their own). */
export function createSoundEngine(): SoundEngine {
  return new WebSoundEngine();
}

export const sound: SoundEngine = createSoundEngine();
