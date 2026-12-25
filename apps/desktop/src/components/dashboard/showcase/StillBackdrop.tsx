import { useEffect, useRef } from "react";
import type { AnimatedBackground } from "../../../domain/animatedBackgrounds";
import type { Size } from "../../../domain/showcase";
import { StudioGl } from "../../../lib/studioGl";

/** The moment shown in the picker, so the image looks like the choice. */
export const stillBackdropTime = 4;
/** Sharp enough for a 2× export; the shapes are soft, so 3× only enlarges them. */
const pixelRatio = 2;

type StillBackdropProps = { background: AnimatedBackground; size: Size };

/**
 * One frame of a moving backdrop, for a still image. Without a graphics card
 * the canvas stays clear and the plain colours behind it show.
 */
export function StillBackdrop({ background, size }: StillBackdropProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const effectsRef = useRef<StudioGl | null>(null);
  const width = Math.max(1, Math.round(size.width * pixelRatio));
  const height = Math.max(1, Math.round(size.height * pixelRatio));

  // One context serves every redraw while a colour or slider is dragged.
  useEffect(() => {
    const effects = new StudioGl();
    effectsRef.current = effects;
    return (): void => {
      effectsRef.current = null;
      effects.close();
    };
  }, []);

  useEffect(() => {
    if (typeof OffscreenCanvas === "undefined") return;
    const context = canvasRef.current?.getContext("2d") ?? null;
    if (context === null) return;
    // Speed is a video setting; a stored one must not shift the still.
    effectsRef.current?.background(context, { ...background, speed: 100 }, { width, height }, stillBackdropTime);
  }, [background, height, width]);

  return <canvas aria-hidden="true" className="block size-full" height={height} ref={canvasRef} width={width} />;
}
