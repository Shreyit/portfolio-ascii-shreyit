"use client";

// The interactive deck. Loaded lazily by DeckIsland, so GSAP and its
// Draggable/Inertia plugins only arrive once the deck is on screen.
import { TechIcon } from "@/components/icons/TechIcon";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { gsap } from "@/lib/motion/gsap-setup";
import { Draggable } from "gsap/Draggable";
import { InertiaPlugin } from "gsap/InertiaPlugin";
import { useReducedMotion } from "@/lib/motion/use-reduced-motion";
import { loadSound } from "@/lib/sound/lazy";
import type { Sfx } from "@/lib/sound/engine";
import {
  ARCHETYPE,
  FILTERS,
  KIND_LABEL,
  cardName,
  fanLayout,
  filterCards,
  riffleSequence,
  seededRng,
  shuffled,
  restHeight,
  stageFor,
  type CardPose,
  type DeckCard,
  type DeckFilter,
} from "./deck";
import { Dial, EmblemDefs } from "./Emblem";
import styles from "./deck.module.css";

if (typeof window !== "undefined")
  gsap.registerPlugin(Draggable, InertiaPlugin);

/** Cards needed before the fan can be spun (fewer just sit still). */
const SPIN_MIN = 6;
/** Degrees of spin per dragged pixel. */
const SPIN_PER_PX = 0.09;
/** Where the stack gathers, relative to the fan apex. */
const STACK_Y = 26;

const sfx = (kind: Sfx, pan?: number) =>
  void loadSound().then((s) => s.sfx(kind, { pan, intensity: 0.5 }));

const toneVar = (card: DeckCard) =>
  ({ "--tone": `var(--tone-${card.tone})` }) as CSSProperties;

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(
    el?.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? ""),
  );
}

export default function DeckTable({ cards }: { cards: DeckCard[] }) {
  const reduced = useReducedMotion();
  const uid = `deck${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const emblem = `${uid}-emblem`;
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  const [filter, setFilter] = useState<DeckFilter>("all");
  const [order, setOrder] = useState<string[]>(() => cards.map((c) => c.id));
  const [picked, setPicked] = useState<string | null>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const [width, setWidth] = useState(0);
  const [glow, setGlow] = useState(false);
  const [status, setStatus] = useState("");

  const stageRef = useRef<HTMLDivElement>(null);
  const fanRef = useRef<HTMLDivElement>(null);
  const proxyRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLButtonElement>());
  const spin = useRef(0);
  const busy = useRef(false);
  /** True while a picked card is still turning over. */
  const opening = useRef(false);
  const seed = useRef(1);
  const intro = useRef<"deal" | "set">("deal");
  const inView = useRef(false);
  const timeline = useRef<gsap.core.Timeline | null>(null);

  const geo = useMemo(() => stageFor(width || 900), [width]);

  // Latest state for listeners registered once.
  const live = useRef({ order, picked, geo, reduced });
  useLayoutEffect(() => {
    live.current = { order, picked, geo, reduced };
  });

  const cardEl = (id: string) => els.current.get(id) ?? null;

  const poses = useCallback(
    (ids: string[], offset = spin.current): CardPose[] =>
      fanLayout(ids.length, {
        ...live.current.geo,
        offset: ids.length >= SPIN_MIN ? offset : 0,
      }),
    [],
  );

  /** Puts every card at its fan pose right away (drag frames, resizes). */
  const placeNow = useCallback(() => {
    const { order: ids } = live.current;
    const ps = poses(ids);
    ids.forEach((id, i) => {
      const el = cardEl(id);
      const p = ps[i];
      if (!el || !p) return;
      gsap.set(el, {
        xPercent: -50,
        yPercent: -50,
        x: p.x,
        y: p.y,
        rotation: p.rotation,
        rotationY: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: p.opacity,
        visibility: p.opacity > 0.02 ? "visible" : "hidden",
        zIndex: i + 1,
      });
    });
  }, [poses]);

  // Measure the stage.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    setWidth(stage.clientWidth);
    const ro = new ResizeObserver(() => setWidth(stage.clientWidth));
    ro.observe(stage);
    const io = new IntersectionObserver(
      (entries) => {
        inView.current = entries.some((e) => e.isIntersecting);
      },
      { threshold: 0.3 },
    );
    io.observe(stage);
    return () => {
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  // Lay the fan out whenever the cards or the stage change.
  useLayoutEffect(() => {
    if (!width || live.current.picked) return;
    const mode = intro.current;
    intro.current = "set";
    if (mode === "set" || reduced) {
      placeNow();
      return;
    }
    // Deal: the cards slide out of a stack into the fan. Not "busy": a
    // pick or shuffle simply takes over from wherever the cards are.
    timeline.current?.kill();
    const ps = poses(order);
    const tl = gsap.timeline();
    order.forEach((id, i) => {
      const el = cardEl(id);
      const p = ps[i];
      if (!el || !p) return;
      tl.fromTo(
        el,
        {
          xPercent: -50,
          yPercent: -50,
          x: 0,
          y: STACK_Y - i * 0.6,
          rotation: 0,
          rotationY: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 0,
          visibility: "visible",
          zIndex: i + 1,
        },
        {
          x: p.x,
          y: p.y,
          rotation: p.rotation,
          opacity: p.opacity,
          duration: 0.5,
          ease: "power3.out",
        },
        i * 0.04,
      );
    });
    tl.call(() => sfx("deal"), [], 0.05);
    timeline.current = tl;
  }, [order, width, reduced, placeNow, poses]);

  // Spin the fan by dragging, with inertia on release.
  useEffect(() => {
    const proxy = proxyRef.current;
    const fan = fanRef.current;
    if (!proxy || !fan) return;
    let startSpin = 0;
    let startX = 0;
    const [drag] = Draggable.create(proxy, {
      type: "x",
      trigger: fan,
      inertia: true,
      dragClickables: true,
      allowContextMenu: true,
      minimumMovement: 6,
      cursor: "grab",
      activeCursor: "grabbing",
      onPress() {
        timeline.current?.progress(1);
        startSpin = spin.current;
        startX = this.x;
      },
      onDrag() {
        spin.current = startSpin + (this.x - startX) * SPIN_PER_PX;
        placeNow();
      },
      onThrowUpdate() {
        spin.current = startSpin + (this.x - startX) * SPIN_PER_PX;
        placeNow();
      },
    });
    return () => {
      drag?.kill();
    };
  }, [placeNow]);

  // The fan only spins when there is something to spin and nothing picked.
  useEffect(() => {
    const drag = proxyRef.current && Draggable.get(proxyRef.current);
    if (!drag) return;
    if (picked || order.length < SPIN_MIN) drag.disable();
    else drag.enable();
  }, [picked, order.length]);

  const pick = useCallback((id: string) => {
    if (busy.current || live.current.picked) return;
    setPicked(id);
  }, []);

  // Picking: the card flies to the middle, grows and turns over.
  useLayoutEffect(() => {
    if (!picked) return;
    const dialog = dialogRef.current;
    const el = cardEl(picked);
    if (!dialog || !el) return;
    const { geo: g, order: ids } = live.current;
    const others = ids.filter((id) => id !== picked);
    const ps = poses(ids, 0);
    const aside = (id: string) => {
      const p = ps[ids.indexOf(id)]!;
      const side = Math.sign(p.x) || 1;
      return {
        x: p.x * 1.25 + side * g.cardW * 0.7,
        y: p.y + g.cardH * 0.35,
        rotation: p.rotation * 1.4,
        opacity: 0.16,
      };
    };
    gsap.set(dialog, { xPercent: -50, yPercent: -50 });
    const done = () => {
      busy.current = false;
      opening.current = false;
      dialog.focus({ preventScroll: true });
      setGlow(true);
    };
    timeline.current?.kill();
    if (reduced) {
      others.forEach((id) => gsap.set(cardEl(id), aside(id)));
      gsap.set(el, { autoAlpha: 0 });
      gsap.set(dialog, { rotationY: 0, autoAlpha: 1 });
      done();
      return;
    }
    busy.current = true;
    opening.current = true;
    gsap.set(dialog, { rotationY: -90, autoAlpha: 0 });
    const tl = gsap.timeline({ onComplete: done });
    others.forEach((id) =>
      tl.to(
        cardEl(id),
        { ...aside(id), duration: 0.45, ease: "power3.out" },
        0,
      ),
    );
    tl.set(el, { zIndex: 100 }, 0)
      .to(
        el,
        {
          x: 0,
          y: g.faceY - g.apexY,
          rotation: 0,
          scaleX: g.faceW / g.cardW,
          scaleY: g.faceH / g.cardH,
          opacity: 1,
          duration: 0.5,
          ease: "power3.inOut",
        },
        0,
      )
      .call(() => sfx("flip"), [], 0.44)
      .to(el, { rotationY: 90, duration: 0.14, ease: "power1.in" }, 0.5)
      .set(el, { autoAlpha: 0 })
      .set(dialog, { autoAlpha: 1 })
      .to(dialog, { rotationY: 0, duration: 0.3, ease: "back.out(1.3)" });
    timeline.current = tl;
  }, [picked, reduced, poses]);

  const close = useCallback(() => {
    const { picked: id, order: ids, reduced: still } = live.current;
    const dialog = dialogRef.current;
    // A press while the card is still turning over finishes the turn first.
    if (opening.current) timeline.current?.progress(1);
    if (!id || busy.current || !dialog) return;
    const el = cardEl(id);
    spin.current = 0;
    const finish = () => {
      busy.current = false;
      setGlow(false);
      setPicked(null);
      el?.focus({ preventScroll: true });
    };
    if (still || !el) {
      placeNow();
      finish();
      return;
    }
    busy.current = true;
    const ps = poses(ids, 0);
    const tl = gsap.timeline({ onComplete: finish });
    tl.to(dialog, { rotationY: 90, duration: 0.14, ease: "power1.in" })
      .set(dialog, { autoAlpha: 0 })
      .set(el, { autoAlpha: 1, rotationY: -90 })
      .to(el, { rotationY: 0, duration: 0.14, ease: "power1.out" })
      .call(() => sfx("deal"));
    const back = tl.duration();
    ids.forEach((cid, i) => {
      const p = ps[i];
      if (!p) return;
      tl.to(
        cardEl(cid),
        {
          x: p.x,
          y: p.y,
          rotation: p.rotation,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          zIndex: i + 1,
          duration: 0.45,
          ease: "power3.inOut",
        },
        cid === id ? back : back - 0.1,
      );
    });
    timeline.current = tl;
  }, [placeNow, poses]);

  const shuffle = useCallback(() => {
    const { order: ids, picked: open, reduced: still, geo: g } = live.current;
    if (busy.current || open || ids.length < 2) return;
    const next = shuffled(ids, seededRng(seed.current++ * 7919));
    spin.current = 0;
    setStatus(`Shuffled ${ids.length} cards`);
    if (still) {
      intro.current = "set";
      setOrder(next);
      return;
    }
    busy.current = true;
    timeline.current?.kill();
    const n = ids.length;
    const all = ids.map(cardEl);
    const cut = Math.ceil(n / 2);
    const tl = gsap.timeline({
      onComplete: () => {
        busy.current = false;
        intro.current = "set";
        setOrder(next);
      },
    });
    // Gather into a squared-up stack.
    tl.to(
      all,
      {
        x: (i: number) => (i - n / 2) * 0.7,
        y: (i: number) => STACK_Y - i * 0.6,
        rotation: (i: number) => ((i * 37) % 7) - 3,
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        visibility: "visible",
        zIndex: (i: number) => i + 1,
        duration: 0.28,
        ease: "power2.in",
        stagger: { each: 0.012, from: "edges" },
      },
      0,
    );
    // Cut into two halves.
    tl.to(
      all.slice(0, cut),
      {
        x: -g.cardW * 0.62,
        y: STACK_Y + 6,
        rotation: -10,
        duration: 0.16,
        ease: "power2.out",
      },
      0.34,
    ).to(
      all.slice(cut),
      {
        x: g.cardW * 0.62,
        y: STACK_Y + 6,
        rotation: 10,
        duration: 0.16,
        ease: "power2.out",
      },
      0.34,
    );
    // Riffle: alternate cards arc in from each half.
    const gap = Math.min(0.026, 0.3 / n);
    const start = 0.52;
    tl.call(() => sfx("riffle"), [], start - 0.04);
    riffleSequence(n).forEach((k, slot) => {
      const el = all[k] ?? null;
      const t = start + slot * gap;
      tl.set(el, { zIndex: slot + 1 }, t)
        .to(el, { x: 0, rotation: 0, duration: 0.12, ease: "power1.in" }, t)
        .to(
          el,
          {
            y: STACK_Y - 16 - slot * 0.6,
            duration: 0.06,
            ease: "sine.out",
            yoyo: true,
            repeat: 1,
          },
          t,
        );
    });
    // Fan back out in the new order.
    const fanAt = start + n * gap + 0.12;
    const ps = poses(next, 0);
    tl.call(() => sfx("deal"), [], fanAt);
    next.forEach((id, i) => {
      const p = ps[i];
      if (!p) return;
      tl.to(
        cardEl(id),
        {
          x: p.x,
          y: p.y,
          rotation: p.rotation,
          opacity: p.opacity,
          zIndex: i + 1,
          duration: 0.4,
          ease: "power3.out",
        },
        fanAt + i * 0.018,
      );
    });
    timeline.current = tl;
  }, [poses]);

  const pickRandom = () => {
    const ids = live.current.order;
    if (!ids.length) return;
    const id = ids[Math.floor(Math.random() * ids.length)];
    if (id) pick(id);
  };

  const choose = (f: DeckFilter) => {
    if (f === filter || busy.current || picked) return;
    const ids = filterCards(cards, f).map((c) => c.id);
    spin.current = 0;
    intro.current = "deal";
    setFilter(f);
    setOrder(ids);
    setFocusIndex(0);
    setStatus(
      `${ids.length} ${ids.length === 1 ? "card" : "cards"} on the table`,
    );
  };

  // Keys: 1 shuffles while the deck is on screen; Escape or h put a card back.
  const actions = useRef({ shuffle, close });
  useLayoutEffect(() => {
    actions.current = { shuffle, close };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (live.current.picked && (e.key === "Escape" || e.key === "h")) {
        e.preventDefault();
        actions.current.close();
      } else if (e.key === "1" && inView.current && !live.current.picked) {
        actions.current.shuffle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A press anywhere outside the open card puts it back.
  useEffect(() => {
    if (!picked) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && dialogRef.current?.contains(target)) return;
      actions.current.close();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [picked]);

  const moveFocus = (e: ReactKeyboardEvent) => {
    const n = order.length;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown")
      next = (focusIndex + 1) % n;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
      next = (focusIndex - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    if (next === null) return;
    e.preventDefault();
    if (spin.current && !busy.current) {
      spin.current = 0;
      placeNow();
    }
    setFocusIndex(next);
    const id = order[next];
    if (id) cardEl(id)?.focus();
  };

  const card = picked ? byId.get(picked) : undefined;
  const stageStyle = {
    "--card-w": `${geo.cardW}px`,
    "--card-h": `${geo.cardH}px`,
    "--face-w": `${geo.faceW}px`,
    "--face-h": `${geo.faceH}px`,
    "--stage-h": `${picked ? geo.stageH : restHeight(geo, order.length)}px`,
    "--apex": `${geo.apexY}px`,
    "--face-y": `${geo.faceY}px`,
  } as CSSProperties;

  return (
    <div className={styles.table}>
      <EmblemDefs id={emblem} />
      <div className={styles.controls}>
        <div className={styles.keys}>
          <button type="button" className={styles.keycap} onClick={pickRandom}>
            <kbd>click</kbd> pick a card
          </button>
          <button
            type="button"
            className={styles.keycap}
            onClick={shuffle}
            aria-keyshortcuts="1"
          >
            <kbd>1</kbd> shuffle
          </button>
        </div>
        <div className={styles.chips} role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={styles.chip}
              aria-pressed={filter === f.id}
              onClick={() => choose(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={stageRef}
        className={styles.stage}
        style={stageStyle}
        data-picked={picked ? "true" : "false"}
      >
        <div className={styles.dial}>
          <Dial />
        </div>
        <div
          ref={fanRef}
          className={styles.fan}
          role="group"
          aria-label={`Face-down deck, ${order.length} ${order.length === 1 ? "card" : "cards"}. Arrow keys move along the fan.`}
          onKeyDown={moveFocus}
        >
          {order.map((id, i) => {
            const c = byId.get(id);
            if (!c) return null;
            return (
              <button
                key={id}
                ref={(el) => {
                  if (el) els.current.set(id, el);
                  else els.current.delete(id);
                }}
                type="button"
                className={styles.card}
                aria-label={cardName(c)}
                data-card={c.kind}
                tabIndex={i === focusIndex ? 0 : -1}
                onFocus={() => setFocusIndex(i)}
                onClick={() => pick(id)}
              >
                <span className={styles.lift}>
                  <svg className={styles.back} aria-hidden="true">
                    <use href={`#${emblem}`} />
                  </svg>
                </span>
              </button>
            );
          })}
        </div>
        <div ref={proxyRef} className={styles.proxy} aria-hidden="true" />

        {card ? (
          <div
            ref={dialogRef}
            className={styles.dialog}
            role="dialog"
            aria-modal="false"
            aria-labelledby={`${uid}-title`}
            tabIndex={-1}
          >
            <Face card={card} titleId={`${uid}-title`} glow={glow} />
            <button type="button" className={styles.backKey} onClick={close}>
              <kbd>h</kbd> back to the deck
            </button>
          </div>
        ) : null}
      </div>
      <p className="visually-hidden" aria-live="polite">
        {status}
      </p>
    </div>
  );
}

function Face({
  card,
  titleId,
  glow,
}: {
  card: DeckCard;
  titleId: string;
  glow: boolean;
}) {
  return (
    <article
      className={styles.face}
      style={toneVar(card)}
      data-kind={card.kind}
      data-glow={glow ? "on" : "off"}
    >
      <header className={styles.faceTop}>
        <span aria-hidden="true">·</span>
        <span className={styles.numeral}>{card.numeral}</span>
        <span aria-hidden="true">·</span>
      </header>
      <div className={styles.faceBody}>
        {card.kind === "project" ? (
          <>
            {card.image ? (
              <div className={styles.shot}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={card.image.src}
                  alt={card.image.alt}
                  decoding="async"
                />
              </div>
            ) : null}
            <p className={styles.kind}>{KIND_LABEL[card.kind]}</p>
            <h3 id={titleId} className={styles.faceTitle}>
              {card.title}
            </h3>
            {card.tagline ? (
              <p className={styles.tagline}>{card.tagline}</p>
            ) : null}
            {card.numbers.length ? (
              <dl className={styles.numbers}>
                {card.numbers.map((n) => (
                  <div key={n.label}>
                    <dt>{n.label}</dt>
                    <dd>{n.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {card.stack.length ? (
              <ul role="list" className={styles.stack} aria-label="Stack">
                {card.stack.map((s) => (
                  <li key={s}>
                    <TechIcon name={s} />
                    {s}
                  </li>
                ))}
              </ul>
            ) : null}
            {card.links.length ? (
              <p className={styles.links}>
                {card.links.map((l) => (
                  <a key={l.href} href={l.href}>
                    {l.label} <span aria-hidden="true">↗</span>
                  </a>
                ))}
              </p>
            ) : null}
          </>
        ) : card.kind === "achievement" ? (
          <div className={styles.centred}>
            <p className={styles.kind}>{KIND_LABEL[card.kind]}</p>
            <Sigil />
            <p className={styles.result}>{card.result}</p>
            <h3 id={titleId} className={styles.faceTitle}>
              {card.event}
            </h3>
            <p className={styles.tagline}>by {card.organiser}</p>
            {card.project ? (
              <p className={styles.meta}>with {card.project}</p>
            ) : null}
            {card.note ? <p className={styles.note}>{card.note}</p> : null}
            {card.when ? <p className={styles.when}>{card.when}</p> : null}
          </div>
        ) : (
          <div className={styles.centred}>
            <p className={styles.kind}>{KIND_LABEL[card.kind]}</p>
            <Sigil seal />
            <h3 id={titleId} className={styles.faceTitle}>
              {card.title}
            </h3>
            <p className={styles.tagline}>{card.issuer}</p>
            {card.when ? <p className={styles.when}>{card.when}</p> : null}
          </div>
        )}
      </div>
      <footer className={styles.band}>{ARCHETYPE[card.kind]}</footer>
    </article>
  );
}

/** A dotted crown (achievement) or wax seal (certificate) for the face. */
function Sigil({ seal = false }: { seal?: boolean }) {
  const dot = { strokeDasharray: "0 3", strokeLinecap: "round" as const };
  return (
    <svg className={styles.sigil} viewBox="0 0 60 60" aria-hidden="true">
      <g fill="none" stroke="var(--tone)" strokeWidth="1.6">
        <circle cx="30" cy="30" r="27" {...dot} />
        {seal ? (
          <>
            <circle cx="30" cy="30" r="17" />
            <path d="M22 30 l5 5 11 -11" strokeWidth="2.4" />
          </>
        ) : (
          <path d="M15 40 L13 21 L22 29 L30 16 L38 29 L47 21 L45 40 Z" />
        )}
      </g>
      {seal ? null : (
        <path d="M16 44 H44" stroke="var(--tone)" strokeWidth="1.6" {...dot} />
      )}
    </svg>
  );
}
