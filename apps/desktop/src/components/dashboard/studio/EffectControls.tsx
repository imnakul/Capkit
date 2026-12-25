import { useEffect, useRef, useState } from "react";
import {
  animatedBackground, animatedFallbackCss, animatedStyles, backgroundPalettes, paletteIdOf,
  type AnimatedBackground, type AnimatedBackgroundId, type Palette,
} from "../../../domain/animatedBackgrounds";
import { clickEffects, withClickEffect, type ClickEffectId, type ClickSettings } from "../../../domain/clickEffects";
import { projectSheet, tiltPresets, type MagnifierSettings, type TiltPreset, type TiltSettings } from "../../../domain/studioCamera";
import { StudioGl } from "../../../lib/studioGl";
import { ColorField, ColorWell, ControlLabel, Toggle } from "../../ui/fields";
import { Notice } from "../../ui/Notice";
import { Slider } from "../../ui/Slider";
import { Tile } from "../../ui/Tile";
import { stillBackdropTime } from "../showcase/StillBackdrop";

/* -------------------------------------------------------------------------- */
/* Moving backdrop                                                             */
/* -------------------------------------------------------------------------- */

const thumbnail = { width: 156, height: 120 };
type AnimatedBackdropProps = {
  /** For an image: one frame is used, so pace and GIF settings are left out. */
  still?: boolean;
  selected: AnimatedBackground | null;
  onSelect: (background: AnimatedBackground) => void;
};

/** The moving backdrops, and the colours and pace of the chosen one. */
export function AnimatedBackdrop({ still = false, selected, onSelect }: AnimatedBackdropProps): React.JSX.Element {
  const [plain, setPlain] = useState(false);
  const canvases = useRef(new Map<AnimatedBackgroundId, HTMLCanvasElement>());

  // Each thumbnail is one real frame. The graphics card is let go right after,
  // and without one the plain colours underneath stay visible.
  useEffect(() => {
    if (typeof OffscreenCanvas === "undefined") {
      setPlain(true);
      return;
    }
    const effects = new StudioGl();
    for (const [id, canvas] of canvases.current) {
      const context = canvas.getContext("2d");
      if (context === null || !effects.background(context, animatedBackground(id), thumbnail, stillBackdropTime)) break;
    }
    setPlain(!effects.available);
    effects.close();
  }, []);

  function choose(id: AnimatedBackgroundId): void {
    const next = animatedBackground(id);
    onSelect(selected === null ? next : { ...next, speed: selected.speed, grain: selected.grain, moveInGif: selected.moveInGif });
  }

  return (
    <>
      {/* The video side already says this once for all of its effects. */}
      {still && plain ? <Notice tone="warning">Studio can’t use this computer’s graphics card, so these appear as plain colours.</Notice> : null}
      <div className="grid grid-cols-3 gap-2">
        {animatedStyles.map((style) => (
          <Tile
            active={selected?.id === style.id}
            caption={style.label}
            className="aspect-[1.3]"
            key={style.id}
            label={`Use the ${still ? "flowing" : "moving"} ${style.label} backdrop`}
            preview={
              <span className="block size-full" style={{ background: animatedFallbackCss(animatedBackground(style.id).colors) }}>
                <canvas
                  aria-hidden="true"
                  className="block size-full"
                  height={thumbnail.height}
                  ref={(canvas) => {
                    if (canvas === null) canvases.current.delete(style.id);
                    else canvases.current.set(style.id, canvas);
                  }}
                  width={thumbnail.width}
                />
              </span>
            }
            onClick={() => choose(style.id)}
          />
        ))}
      </div>
      {selected === null ? null : <AnimatedOptions selected={selected} still={still} onSelect={onSelect} />}
    </>
  );
}

const colorRoles = ["Base", "Main", "Accent", "Highlight"] as const;

type AnimatedOptionsProps = { selected: AnimatedBackground; still: boolean; onSelect: (background: AnimatedBackground) => void };

function AnimatedOptions({ selected, still, onSelect }: AnimatedOptionsProps): React.JSX.Element {
  const paletteId = paletteIdOf(selected.colors);

  function recolor(index: number, value: string): void {
    const [base, main, accent, highlight] = selected.colors;
    const colors: Palette = [
      index === 0 ? value : base, index === 1 ? value : main, index === 2 ? value : accent, index === 3 ? value : highlight,
    ];
    onSelect({ ...selected, colors });
  }

  return (
    <>
      <ControlLabel hint={backgroundPalettes.find((palette) => palette.id === paletteId)?.label ?? "Your own"} label="Colours" />
      <div aria-label="Colour sets" className="grid grid-cols-8 gap-1.5" role="group">
        {backgroundPalettes.map((palette) => (
          <Tile
            active={palette.id === paletteId}
            className="aspect-square"
            key={palette.id}
            label={`Use the ${palette.label} colours`}
            preview={<span className="block size-full" style={{ background: animatedFallbackCss(palette.colors) }} />}
            title={palette.label}
            onClick={() => onSelect({ ...selected, colors: palette.colors })}
          />
        ))}
      </div>
      <div className="flex gap-2">
        {colorRoles.map((role, index) => (
          <ColorWell key={role} label={`${role} colour`} value={selected.colors[index] ?? selected.colors[0]} onChange={(value) => recolor(index, value)} />
        ))}
      </div>
      {still ? null : <Slider label="Speed" max={300} min={0} suffix="%" value={selected.speed} onChange={(speed) => onSelect({ ...selected, speed })} />}
      <Slider label="Grain" max={100} min={0} suffix="%" value={selected.grain} onChange={(grain) => onSelect({ ...selected, grain })} />
      {still ? null : <Toggle checked={selected.moveInGif} label="Move in GIFs (larger files)" onChange={(moveInGif) => onSelect({ ...selected, moveInGif })} />}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* 3D tilt                                                                     */
/* -------------------------------------------------------------------------- */

const tiltLabels: Readonly<Record<TiltPreset, string>> = { none: "Flat", left: "Left", right: "Right", back: "Lean back", corner: "Corner" };

/** Drawn with the same maths as the video, so the picture shows the real angle. */
function TiltPreview({ preset }: { preset: TiltPreset }): React.JSX.Element {
  const corners = projectSheet({ x: 14, y: 14, width: 50, height: 32 }, preset, 1);
  return (
    <svg aria-hidden="true" className="size-full bg-content/4 text-content" viewBox="0 0 78 60">
      <polygon className="fill-content/15 stroke-content/60" points={corners.map((corner) => `${corner.x.toFixed(2)},${corner.y.toFixed(2)}`).join(" ")} strokeLinejoin="round" strokeWidth="1.5" />
    </svg>
  );
}

export function TiltControls({ tilt, onChange }: { tilt: TiltSettings; onChange: (tilt: TiltSettings) => void }): React.JSX.Element {
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        {tiltPresets.map((preset) => (
          <Tile
            active={tilt.preset === preset}
            caption={tiltLabels[preset]}
            className="aspect-[1.3]"
            key={preset}
            label={preset === "none" ? "Show the video flat" : `Tilt the video: ${tiltLabels[preset]}`}
            preview={<TiltPreview preset={preset} />}
            onClick={() => onChange({ ...tilt, preset })}
          />
        ))}
      </div>
      {tilt.preset === "none" ? null : (
        <>
          <Slider label="Angle" max={100} min={10} suffix="%" value={tilt.strength} onChange={(strength) => onChange({ ...tilt, strength })} />
          <Toggle checked={tilt.flattenOnZoom} label="Face forward when zoomed in" onChange={(flattenOnZoom) => onChange({ ...tilt, flattenOnZoom })} />
        </>
      )}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Clicks                                                                      */
/* -------------------------------------------------------------------------- */

type RingSketch = { readonly radius: number; readonly opacity: number; readonly width: number; readonly filled?: true };

const clickSketches: Readonly<Record<ClickEffectId, readonly RingSketch[]>> = {
  ripple: [{ radius: 22, opacity: 0.2, width: 1.5 }, { radius: 15, opacity: 0.4, width: 2 }, { radius: 8, opacity: 0.7, width: 2.5 }],
  shockwave: [{ radius: 20, opacity: 0.25, width: 7 }, { radius: 20, opacity: 0.7, width: 1.5 }],
  spotlight: [{ radius: 17, opacity: 0.35, width: 0, filled: true }],
  double: [{ radius: 18, opacity: 0.4, width: 2 }, { radius: 10, opacity: 0.8, width: 2 }],
  ring: [{ radius: 14, opacity: 0.8, width: 2.5 }],
};

function ClickSketch({ id }: { id: ClickEffectId }): React.JSX.Element {
  return (
    <svg aria-hidden="true" className="size-full bg-content/4 text-content" viewBox="0 0 78 60">
      {clickSketches[id].map((ring) => (
        <circle
          cx="39"
          cy="30"
          fill={ring.filled === true ? "currentColor" : "none"}
          key={`${String(ring.radius)}-${String(ring.width)}`}
          opacity={ring.opacity}
          r={ring.radius}
          stroke="currentColor"
          strokeWidth={ring.width}
        />
      ))}
      <circle cx="39" cy="30" fill="currentColor" r="2.5" />
    </svg>
  );
}

type ClickControlsProps = {
  shown: boolean;
  click: ClickSettings;
  onChange: (shown: boolean, click: ClickSettings) => void;
};

export function ClickControls({ shown, click, onChange }: ClickControlsProps): React.JSX.Element {
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <Tile
          active={!shown}
          caption="None"
          className="aspect-[1.3]"
          label="Show nothing on click"
          preview={<span className="block size-full bg-content/4" />}
          onClick={() => onChange(false, click)}
        />
        {clickEffects.map((effect) => (
          <Tile
            active={shown && click.effect === effect.id}
            caption={effect.label}
            className="aspect-[1.3]"
            key={effect.id}
            label={`Use the ${effect.label} click effect`}
            preview={<ClickSketch id={effect.id} />}
            onClick={() => onChange(true, withClickEffect(click, effect.id))}
          />
        ))}
      </div>
      {shown ? (
        <>
          <ColorField label="Click colour" value={click.color} onChange={(color) => onChange(true, { ...click, color })} />
          <Slider label="Reach" max={250} min={40} suffix="%" value={click.size} onChange={(size) => onChange(true, { ...click, size })} />
          <Slider label="Strength" max={200} min={20} suffix="%" value={click.strength} onChange={(strength) => onChange(true, { ...click, strength })} />
          <Slider
            display={`${click.duration.toFixed(2)} s`}
            label="Duration"
            max={200}
            min={20}
            suffix=" s"
            value={Math.round(click.duration * 100)}
            onChange={(value) => onChange(true, { ...click, duration: value / 100 })}
          />
        </>
      ) : null}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Magnifier                                                                   */
/* -------------------------------------------------------------------------- */

export function MagnifierControls({ magnifier, onChange }: { magnifier: MagnifierSettings; onChange: (magnifier: MagnifierSettings) => void }): React.JSX.Element {
  return (
    <>
      <Toggle checked={magnifier.show} label="Glass follows the pointer" onChange={(show) => onChange({ ...magnifier, show })} />
      {magnifier.show ? (
        <>
          <Slider label="Glass size" max={70} min={15} suffix="%" value={magnifier.size} onChange={(size) => onChange({ ...magnifier, size })} />
          <Slider display={`${magnifier.zoom.toFixed(1)}×`} label="Glass zoom" max={40} min={12} suffix="×" value={Math.round(magnifier.zoom * 10)} onChange={(value) => onChange({ ...magnifier, zoom: value / 10 })} />
        </>
      ) : null}
    </>
  );
}
