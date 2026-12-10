"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { AsciiCanvas } from "@/components/ascii/AsciiCanvas";
import { SCENES, STAGE, STAGE_SMALL } from "./registry";
import { defaultParams, type SceneParam, type SceneParams } from "./types";

const formatValue = (p: SceneParam, v: number) => {
  const decimals = Math.max(0, -Math.floor(Math.log10(p.step) + 1e-9));
  return v.toFixed(Math.min(decimals, 4));
};

export default function ScenesLab() {
  const [active, setActive] = useState(0);
  const [run, setRun] = useState(0); // bumped by "reset" to restart the sim
  const [small, setSmall] = useState(false);
  // Live parameter objects, one per scene, kept across tab switches. The
  // running scene reads these every frame; React state only mirrors them
  // for the slider labels.
  const [params] = useState(
    () =>
      new Map<string, SceneParams>(
        SCENES.map(({ def }) => [def.id, defaultParams(def)]),
      ),
  );
  const [, setVersion] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 40rem)");
    const update = () => setSmall(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const entry = SCENES[active]!;
  const { def } = entry;
  const live = params.get(def.id)!;
  const size = small ? STAGE_SMALL : STAGE;

  const factory = useCallback(
    () => def.create(params.get(def.id)!),
    [def, params],
  );

  const select = (i: number) => {
    const next = (i + SCENES.length) % SCENES.length;
    setActive(next);
    tabs.current[next]?.focus();
  };

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowRight") select(active + 1);
    else if (event.key === "ArrowLeft") select(active - 1);
    else if (event.key === "Home") select(0);
    else if (event.key === "End") select(SCENES.length - 1);
    else return;
    event.preventDefault();
  };

  const setParam = (key: string, value: number) => {
    live[key] = value;
    setVersion((v) => v + 1);
  };

  const reset = () => {
    Object.assign(live, defaultParams(def));
    setRun((r) => r + 1);
  };

  return (
    <div
      className="scenes"
      style={{ "--accent": `var(--tone-${entry.tone})` } as CSSProperties}
    >
      <div className="scenes-tabs" role="tablist" aria-label="Scenes">
        {SCENES.map(({ def: d, tone }, i) => (
          <button
            key={d.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`scene-tab-${d.id}`}
            aria-selected={i === active}
            aria-controls="scene-panel"
            tabIndex={i === active ? 0 : -1}
            className="scenes-tab"
            data-active={i === active}
            style={{ "--tab": `var(--tone-${tone})` } as CSSProperties}
            onClick={() => setActive(i)}
            onKeyDown={onTabKey}
          >
            {d.title}
          </button>
        ))}
      </div>

      <div
        id="scene-panel"
        role="tabpanel"
        aria-labelledby={`scene-tab-${def.id}`}
      >
        <AsciiCanvas
          key={`${def.id}:${run}:${size.cols}`}
          scene={factory}
          cols={size.cols}
          rows={size.rows}
          fps={def.fps ?? 30}
          minFontPx={4}
          label={def.caption}
          className="scenes-stage"
          extraColors={def.colors}
        />
        <p className="scenes-caption">
          {def.caption} <span className="scenes-hint">({def.hint})</span>
        </p>

        <div className="scenes-controls">
          <div className="scenes-model">
            <h3>model</h3>
            <ul>
              {def.physics.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <div className="scenes-params">
            <h3>constants</h3>
            {def.params.map((p) => {
              const value = live[p.key] ?? p.value;
              const id = `scene-${def.id}-${p.key}`;
              return (
                <div key={p.key} className="scenes-param">
                  <label htmlFor={id}>{p.label}</label>
                  <input
                    id={id}
                    type="range"
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    value={value}
                    onChange={(e) => setParam(p.key, Number(e.target.value))}
                  />
                  <output htmlFor={id}>{formatValue(p, value)}</output>
                </div>
              );
            })}
            <button type="button" className="scenes-reset" onClick={reset}>
              reset sim
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
